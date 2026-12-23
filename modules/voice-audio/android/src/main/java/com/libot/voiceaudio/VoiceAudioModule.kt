package com.libot.voiceaudio

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.Locale
import kotlin.math.PI
import kotlin.math.sin

// Voice Agent handshake supports an audio-format field for compatibility.
// Native STT sends no uplink frames, but the standard 16 kHz declaration keeps
// that handshake compatible.
private const val UPLINK_ADVERTISED_RATE = 16_000
private const val LOG_TAG = "VoiceAudio"
private const val GOOGLE_TTS_ENGINE = "com.google.android.tts"
private val INTERNAL_TOOL_TEXT = Regex(
  "^\\s*[%/\\s]*(search_books|search_locations|start_book_guidance|start_location_guidance)\\b.*$",
  RegexOption.IGNORE_CASE,
)
/**
 * Owns Android-native recognition and local TTS. No microphone audio or secret
 * crosses the React Native bridge.
 */
class VoiceAudioModule : Module() {
  private val session = VoiceAudioSession(
    contextProvider = { appContext.reactContext },
    emit = ::emitEvent,
  )

  override fun definition() = ModuleDefinition {
    Name("VoiceAudio")
    Events("onVoiceEvent")

    AsyncFunction("warmup") { promise: Promise ->
      session.warmup()
      promise.resolve(null)
    }
    AsyncFunction("connect") { url: String, deviceId: String, robotId: String?, promise: Promise ->
      session.connect(url, deviceId, robotId, promise)
    }
    AsyncFunction("disconnect") { promise: Promise ->
      session.disconnect()
      promise.resolve(null)
    }
    AsyncFunction("speakGreeting") { text: String, promise: Promise ->
      session.speakGreeting(text)
      promise.resolve(null)
    }
    AsyncFunction("speakAnnouncement") { text: String, promise: Promise ->
      session.speakAnnouncement(text, promise)
    }
    AsyncFunction("stopSpeaking") { promise: Promise ->
      session.stopSpeaking()
      promise.resolve(null)
    }
    AsyncFunction("interruptSpeaking") { promise: Promise ->
      session.interruptSpeaking()
      promise.resolve(null)
    }
    AsyncFunction("resumeCapture") { promise: Promise ->
      session.resumeCapture()
      promise.resolve(null)
    }
    AsyncFunction("pauseCapture") { promise: Promise ->
      session.pauseCapture()
      promise.resolve(null)
    }
    AsyncFunction("abort") { promise: Promise ->
      session.abort()
      promise.resolve(null)
    }
    AsyncFunction("endSession") { promise: Promise ->
      // Resolve only after Android microphone and TTS resources are released.
      // JS uses this as the ownership hand-off barrier before restarting Vosk.
      session.endSession { promise.resolve(null) }
    }
    OnDestroy { session.destroy() }
  }

  private fun emitEvent(event: Map<String, Any?>) {
    sendEvent("onVoiceEvent", event)
  }
}

private class VoiceAudioSession(
  private val contextProvider: () -> Context?,
  private val emit: (Map<String, Any?>) -> Unit,
) {
  // Android SpeechRecognizer supplies live Vietnamese partial text. Only the
  // final transcript crosses the network to Voice Agent through `listen/detect`.
  private val mainHandler = Handler(Looper.getMainLooper())
  private val client = OkHttpClient.Builder().pingInterval(15, TimeUnit.SECONDS).build()
  @Volatile private var webSocket: WebSocket? = null
  @Volatile private var intentionallyClosed = false
  @Volatile private var captureRunning = false
  @Volatile private var speechRecognizer: SpeechRecognizer? = null
  @Volatile private var submittedSpeechTurn = false
  @Volatile private var hadSpeechInput = false
  @Volatile private var suppressNextListeningCue = false
  @Volatile private var textToSpeech: TextToSpeech? = null
  @Volatile private var textToSpeechReady = false
  @Volatile private var socketReady = false
  @Volatile private var userMuted = false
  private val retryCaptureRunnable = Runnable {
    if (!userMuted && !intentionallyClosed && webSocket != null) {
      suppressNextListeningCue = true
      startCapture()
    }
  }
  private val queuedTtsText = ArrayDeque<String>()
  private val activeChatUtterances = mutableSetOf<String>()
  private var activeTtsUtteranceId: String? = null
  private var utteranceSequence = 0L
  private var serverTtsStopped = false
  private var pendingGreetingText: String? = null
  private var greetingUtteranceId: String? = null
  private var promptUtteranceId: String? = null
  private val pendingAnnouncementTexts = ArrayDeque<Pair<String, Promise?>>()
  private val announcementPromises = HashMap<String, Promise>()
  private var pendingConnect: Promise? = null
  private var connectedUrl: String? = null
  private var connectedDeviceId: String? = null
  private var connectedRobotId: String? = null
  private var lastRmsEmitMs = 0L
  private var lastListeningCueMs = 0L

  private fun playChime(
    frequenciesHz: IntArray,
    noteDurationMs: Int = 70,
    amplitude: Double = 0.72,
  ) {
    Thread {
      var track: AudioTrack? = null
      try {
        val sampleRate = 22_050
        val samplesPerNote = (sampleRate * noteDurationMs) / 1000
        val totalSamples = samplesPerNote * frequenciesHz.size
        val buffer = ShortArray(totalSamples)
        val fadeSamples = minOf(samplesPerNote / 4, 220)

        for (noteIdx in frequenciesHz.indices) {
          val freq = frequenciesHz[noteIdx].toDouble()
          val offset = noteIdx * samplesPerNote
          for (i in 0 until samplesPerNote) {
            val env = when {
              i < fadeSamples -> i.toDouble() / fadeSamples
              i > samplesPerNote - fadeSamples -> (samplesPerNote - i).toDouble() / fadeSamples
              else -> 1.0
            }
            val sample =
              sin(2.0 * PI * freq * i / sampleRate) * env * amplitude * Short.MAX_VALUE
            buffer[offset + i] =
              sample.toInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
          }
        }

        val attrs = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        val format = AudioFormat.Builder()
          .setSampleRate(sampleRate)
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build()

        track = AudioTrack.Builder()
          .setAudioAttributes(attrs)
          .setAudioFormat(format)
          .setBufferSizeInBytes(buffer.size * 2)
          .setTransferMode(AudioTrack.MODE_STATIC)
          .build()

        track.write(buffer, 0, buffer.size)
        track.play()
        Thread.sleep((noteDurationMs * frequenciesHz.size + 40).toLong())
      } catch (_: Exception) {
        // Ignore if device audio mixer is unavailable
      } finally {
        try {
          track?.stop()
          track?.release()
        } catch (_: Exception) {
          // Ignore release failures
        }
      }
    }.start()
  }

  fun warmup() {
    mainHandler.post {
      prepareNativeTts()
      ensureSpeechRecognizer()
    }
  }

  fun connect(url: String, deviceId: String, robotId: String?, promise: Promise) {
    if (
      webSocket != null &&
      !intentionallyClosed &&
      connectedUrl == url &&
      connectedDeviceId == deviceId &&
      connectedRobotId == robotId
    ) {
      if (socketReady) emit(mapOf("type" to "connected"))
      promise.resolve(null)
      return
    }
    disconnect()
    intentionallyClosed = false
    socketReady = false
    userMuted = false
    connectedUrl = url
    connectedDeviceId = deviceId
    connectedRobotId = robotId
    warmup()
    pendingConnect = promise
    val request = Request.Builder()
      .url(url)
      .header("device-id", deviceId)
      .header("client-id", "libot-mobile")
      .build()
    webSocket = client.newWebSocket(request, object : WebSocketListener() {
      override fun onOpen(socket: WebSocket, response: Response) {
        if (webSocket !== socket) {
          socket.close(1000, "superseded connection")
          return
        }
        socket.send(helloPayload())
      }

      override fun onMessage(socket: WebSocket, text: String) {
        if (webSocket !== socket) return
        onText(text)
      }

      override fun onMessage(socket: WebSocket, bytes: ByteString) {
        if (webSocket !== socket) return
        // Android TTS reads the matching text event, so binary downlink is unused.
      }

      override fun onFailure(socket: WebSocket, throwable: Throwable, response: Response?) {
        // An old connection can fail after a new one has already been opened.
        // It must never reject or release the active voice session.
        if (webSocket !== socket) return
        webSocket = null
        socketReady = false
        Log.e(LOG_TAG, "websocket_failed: ${throwable.message}", throwable)
        pendingConnect?.reject("VOICE_CONNECT_FAILED", throwable.message ?: "Kết nối Voice Agent thất bại.", throwable)
        pendingConnect = null
        if (!intentionallyClosed) {
          emit(mapOf("type" to "error", "code" to "VOICE_CONNECT_FAILED", "text" to "Không thể kết nối trợ lý giọng nói."))
          emit(mapOf("type" to "disconnected"))
        }
        releaseAudio()
      }

      override fun onClosed(socket: WebSocket, code: Int, reason: String) {
        if (webSocket !== socket) return
        webSocket = null
        socketReady = false
        Log.i(LOG_TAG, "websocket_closed code=$code reason=$reason")
        releaseAudio()
        if (!intentionallyClosed) emit(mapOf("type" to "disconnected", "code" to code.toString()))
      }
    })
  }

  fun disconnect() {
    intentionallyClosed = true
    mainHandler.removeCallbacks(retryCaptureRunnable)
    pendingConnect?.resolve(null)
    pendingConnect = null
    // Clear the reference before close(): callbacks are asynchronous and must
    // be recognised as belonging to this intentionally closed old socket.
    val socket = webSocket
    webSocket = null
    socketReady = false
    connectedUrl = null
    connectedDeviceId = null
    connectedRobotId = null
    socket?.close(1000, "client closed")
    releaseAudio()
  }

  fun destroy() {
    disconnect()
    mainHandler.post {
      textToSpeech?.stop()
      textToSpeech?.shutdown()
      textToSpeech = null
      textToSpeechReady = false
    }
  }

  /**
   * Ends a reader's session. `onReleased` runs on the main thread only after
   * SpeechRecognizer and audio capture resources are released.
   */
  fun endSession(onReleased: () -> Unit) {
    abort()
    intentionallyClosed = true
    pendingConnect?.resolve(null)
    pendingConnect = null
    val socket = webSocket
    webSocket = null
    socketReady = false
    connectedUrl = null
    connectedDeviceId = null
    connectedRobotId = null
    socket?.close(1000, "reader session ended")
    releaseAudio {
      Log.i(LOG_TAG, "audio_released session_end")
      emit(mapOf("type" to "session_ended"))
      onReleased()
    }
  }

  fun abort() {
    stopCapture(destroyRecognizer = false)
    webSocket?.send("{\"type\":\"abort\"}")
    mainHandler.post {
      textToSpeech?.stop()
      queuedTtsText.clear()
      activeChatUtterances.clear()
      activeTtsUtteranceId = null
      serverTtsStopped = false
      pendingGreetingText = null
      greetingUtteranceId = null
      promptUtteranceId = null
      pendingAnnouncementTexts.forEach { (_, p) -> p?.resolve(null) }
      pendingAnnouncementTexts.clear()
      announcementPromises.values.forEach { it.resolve(null) }
      announcementPromises.clear()
    }
  }

  fun stopSpeaking() {
    mainHandler.post {
      textToSpeech?.stop()
      queuedTtsText.clear()
      activeChatUtterances.clear()
      activeTtsUtteranceId = null
      serverTtsStopped = false
      pendingGreetingText = null
      greetingUtteranceId = null
      promptUtteranceId = null
      pendingAnnouncementTexts.forEach { (_, p) -> p?.resolve(null) }
      pendingAnnouncementTexts.clear()
      announcementPromises.values.forEach { it.resolve(null) }
      announcementPromises.clear()
    }
  }

  fun interruptSpeaking() {
    mainHandler.post {
      webSocket?.send("{\"type\":\"abort\"}")
      textToSpeech?.stop()
      queuedTtsText.clear()
      activeChatUtterances.clear()
      activeTtsUtteranceId = null
      serverTtsStopped = false
      pendingGreetingText = null
      greetingUtteranceId = null
      promptUtteranceId = null
      pendingAnnouncementTexts.forEach { (_, p) -> p?.resolve(null) }
      pendingAnnouncementTexts.clear()
      announcementPromises.values.forEach { it.resolve(null) }
      announcementPromises.clear()
      if (!intentionallyClosed && webSocket != null && !userMuted) {
        resumeCapture()
      }
    }
  }

  fun speakAnnouncement(rawText: String, promise: Promise? = null) {
    val text = rawText.trim()
    if (text.isBlank()) {
      promise?.resolve(null)
      return
    }
    mainHandler.post {
      stopCapture()
      if (!textToSpeechReady) {
        pendingAnnouncementTexts.addLast(text to promise)
        prepareNativeTts()
        return@post
      }
      speakAnnouncementText(text, promise)
    }
  }

  private fun speakAnnouncementText(text: String, promise: Promise? = null) {
    val engine = textToSpeech
    if (engine == null || !textToSpeechReady) {
      pendingAnnouncementTexts.addLast(text to promise)
      prepareNativeTts()
      return
    }
    stopCapture()
    val utteranceId = "libot-announcement-${++utteranceSequence}"
    if (promise != null) {
      announcementPromises[utteranceId] = promise
    }
    if (engine.speak(text, TextToSpeech.QUEUE_ADD, null, utteranceId) == TextToSpeech.ERROR) {
      announcementPromises.remove(utteranceId)?.resolve(null)
      if (!intentionallyClosed) emit(mapOf("type" to "error", "code" to "ANDROID_TTS_QUEUE_FAILED", "text" to "Không thể phát thông báo tiếng Việt."))
    }
  }

  fun resumeCapture() {
    userMuted = false
    mainHandler.removeCallbacks(retryCaptureRunnable)
    if (!intentionallyClosed && webSocket != null) {
      if (captureRunning) {
        emit(mapOf("type" to "listening"))
      } else {
        startCapture()
      }
    }
  }

  fun pauseCapture() {
    userMuted = true
    captureRunning = false
    mainHandler.removeCallbacks(retryCaptureRunnable)
    stopCapture(destroyRecognizer = true)
    emit(mapOf("type" to "listening_paused"))
  }

  fun speakGreeting(rawText: String) {
    val text = rawText.trim()
    if (text.isBlank()) return
    mainHandler.post {
      if (intentionallyClosed) return@post
      stopCapture()
      if (!textToSpeechReady) {
        pendingGreetingText = text
        prepareNativeTts()
        return@post
      }
      speakGreetingText(text)
    }
  }

  private fun helloPayload(): String {
    val payload = JSONObject()
      .put("type", "hello")
      .put("version", 1)
      .put("transport", "websocket")
      .put("audio_params", JSONObject()
        .put("format", "opus")
        .put("sample_rate", UPLINK_ADVERTISED_RATE)
        .put("channels", 1)
        .put("frame_duration", 60))
      .put("features", JSONObject().put("aec", false))
    if (!connectedDeviceId.isNullOrBlank()) {
      payload.put("device_id", connectedDeviceId)
    }
    if (!connectedRobotId.isNullOrBlank()) {
      payload.put("robot_id", connectedRobotId)
    }
    return payload.toString()
  }

  private fun onText(text: String) {
    try {
      val message = JSONObject(text)
      when (message.optString("type")) {
        "hello" -> {
          socketReady = true
          pendingConnect?.resolve(null)
          pendingConnect = null
          emit(mapOf("type" to "connected"))
          mainHandler.post {
            if (
              !intentionallyClosed &&
              webSocket != null &&
              !userMuted &&
              greetingUtteranceId == null &&
              pendingGreetingText == null &&
              activeTtsUtteranceId == null &&
              activeChatUtterances.isEmpty() &&
              queuedTtsText.isEmpty()
            ) {
              startCapture()
            }
          }
        }
        "stt" -> {
          val transcript = message.optString("text")
          // Voice Agent has completed a user turn. Stop uploading microphone audio
          // before it starts LLM/tool work; otherwise a following ambient frame
          // is interpreted as barge-in and aborts the response.
          if (transcript.isNotBlank()) stopCapture()
          emit(mapOf("type" to "stt", "text" to transcript))
        }
        "tts" -> {
          val state = message.optString("state")
          if (state == "start" || state == "sentence_start") {
            mainHandler.post { serverTtsStopped = false }
          }
          val spokenText = sanitizeAssistantText(message.optString("text"))
          if (spokenText != null) {
            emit(mapOf("type" to "tts", "state" to state, "text" to spokenText))
            if (state == "start" || state == "sentence_start") startNativeTts(spokenText)
          }
          if (state == "stop") finishTtsPlayback()
        }
        "tool_result" -> {
          val tool = message.optString("tool")
          if (tool != "search_books" && tool != "search_locations") return
          val event = mutableMapOf<String, Any?>(
            "type" to "tool_result",
            "tool" to tool,
            "query" to message.optString("query"),
            "totalMatches" to message.optInt("totalMatches", 0),
          )
          if (tool == "search_books") {
            val books = mutableListOf<Map<String, Any?>>()
            val source = message.optJSONArray("books")
            for (index in 0 until (source?.length() ?: 0)) {
              val book = source?.optJSONObject(index) ?: continue
              val bookId = book.optString("bookId")
              val title = book.optString("title")
              if (bookId.isBlank() || title.isBlank()) continue
              books.add(mapOf(
                "bookId" to bookId,
                "title" to title,
                "author" to book.optString("author"),
                "floorName" to if (book.isNull("floorName")) null else book.optString("floorName").ifBlank { null },
                "shelfName" to if (book.isNull("shelfName")) null else book.optString("shelfName").ifBlank { null },
                "levelNumber" to if (book.has("levelNumber") && !book.isNull("levelNumber")) book.optInt("levelNumber") else null,
                "guidanceStatus" to if (book.isNull("guidanceStatus")) null else book.optString("guidanceStatus").ifBlank { null },
                "canGuide" to book.optBoolean("canGuide", false),
                "mapId" to if (book.isNull("mapId")) null else book.optString("mapId").ifBlank { null },
                "endpointId" to if (book.isNull("endpointId")) null else book.optString("endpointId").ifBlank { null },
                "targetX" to if (book.has("targetX") && !book.isNull("targetX")) book.optDouble("targetX") else null,
                "targetY" to if (book.has("targetY") && !book.isNull("targetY")) book.optDouble("targetY") else null,
                "targetTheta" to if (book.has("targetTheta") && !book.isNull("targetTheta")) book.optDouble("targetTheta") else null,
              ))
            }
            event["books"] = books
          } else {
            val locations = mutableListOf<Map<String, Any?>>()
            val source = message.optJSONArray("locations")
            for (index in 0 until (source?.length() ?: 0)) {
              val location = source?.optJSONObject(index) ?: continue
              val endpointId = location.optString("endpointId")
              val name = location.optString("name")
              if (endpointId.isBlank() || name.isBlank()) continue
              locations.add(mapOf(
                "endpointId" to endpointId,
                "name" to name,
                "floorName" to if (location.isNull("floorName")) null else location.optString("floorName").ifBlank { null },
                "guidanceStatus" to if (location.isNull("guidanceStatus")) null else location.optString("guidanceStatus").ifBlank { null },
                "canGuide" to location.optBoolean("canGuide", false),
                "mapId" to if (location.isNull("mapId")) null else location.optString("mapId").ifBlank { null },
                "targetX" to if (location.has("targetX") && !location.isNull("targetX")) location.optDouble("targetX") else null,
                "targetY" to if (location.has("targetY") && !location.isNull("targetY")) location.optDouble("targetY") else null,
                "targetTheta" to if (location.has("targetTheta") && !location.isNull("targetTheta")) location.optDouble("targetTheta") else null,
              ))
            }
            event["locations"] = locations
          }
          emit(event)
        }
        "guidance_started" -> {
          val jobId = message.optString("jobId")
          val workflowCode = message.optString("workflowCode")
          val guidanceKind = message.optString("guidanceKind").ifBlank {
            when (workflowCode) {
              "SEARCH_AND_GUIDE_TO_BOOK" -> "BOOK_GUIDANCE"
              "SEARCH_AND_GUIDE_TO_FACILITY" -> "LOCATION_GUIDANCE"
              else -> ""
            }
          }
          val destinationId = message.optString("destinationId")
          val destinationName = message.optString("destinationName")
          val robotId = message.optString("robotId")
          val executionMode = message.optString("execution_mode")
            .ifBlank { message.optString("runtimeId") }
            .ifBlank { robotId }
          val startStatus = message.optString("startStatus")
          if (jobId.isBlank() || destinationId.isBlank() ||
            destinationName.isBlank() ||
            (guidanceKind != "BOOK_GUIDANCE" && guidanceKind != "LOCATION_GUIDANCE") ||
            (startStatus != "ACCEPTED" && startStatus != "FAILED")) return
          emit(mapOf(
            "type" to "guidance_started",
            "jobId" to jobId,
            "workflowCode" to workflowCode,
            "guidanceKind" to guidanceKind,
            "startStatus" to startStatus,
            "destinationId" to destinationId,
            "destinationName" to destinationName,
            "robotId" to robotId,
            "execution_mode" to executionMode,
            "runtimeId" to executionMode,
          ))
        }
        // The server can report a listening state during the handshake. The
        // kiosk is not actually ready until Android capture has started.
        "listen" -> if (captureRunning) emit(mapOf("type" to "listening", "state" to message.optString("state")))
        "thinking" -> {
          val detail = message.optString("detail").trim()
          if (detail.isNotEmpty()) {
            emit(mapOf("type" to "thinking", "text" to detail))
          } else {
            emit(mapOf("type" to "thinking"))
          }
        }
        "error" -> emit(mapOf("type" to "error", "text" to message.optString("message")))
      }
    } catch (_: Exception) {
      // Ignore occasional non-JSON diagnostics from server.
    }
  }

  private fun getOrCreateSpeechRecognizer(context: Context): SpeechRecognizer {
    val existing = speechRecognizer
    if (existing != null) return existing
    val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
    recognizer.setRecognitionListener(object : RecognitionListener {
      override fun onReadyForSpeech(params: Bundle?) {
        if (captureRunning && !userMuted) {
          val shouldPlayCue = !suppressNextListeningCue
          suppressNextListeningCue = false
          if (shouldPlayCue) {
            val now = SystemClock.elapsedRealtime()
            if (now - lastListeningCueMs > 450L) {
              lastListeningCueMs = now
              // Rising two-note chime (G5 -> C6) at TTS-matched volume
              playChime(intArrayOf(784, 1047), noteDurationMs = 70, amplitude = 0.72)
            }
          }
          emit(mapOf("type" to "listening"))
        }
      }
      override fun onBeginningOfSpeech() {
        if (userMuted || !captureRunning) return
        hadSpeechInput = true
        // A reader has started a turn even before Google can provide a
        // partial transcript. Let React Native reset its idle timer now;
        // otherwise a slow recognizer can close the modal mid-sentence.
        emit(mapOf("type" to "speech_started"))
      }
      override fun onRmsChanged(rmsdB: Float) {
        if (!captureRunning || userMuted || submittedSpeechTurn) return
        val now = SystemClock.elapsedRealtime()
        if (now - lastRmsEmitMs < 55L) return
        lastRmsEmitMs = now
        val level = ((rmsdB + 1f) / 8f).coerceIn(0f, 1f).toDouble()
        emit(mapOf("type" to "rms", "level" to level))
      }
      override fun onBufferReceived(buffer: ByteArray?) = Unit
      override fun onEndOfSpeech() {
        if (captureRunning && !userMuted) emit(mapOf("type" to "thinking"))
      }
      override fun onPartialResults(results: Bundle?) {
        val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
        if (!text.isNullOrBlank() && captureRunning && !submittedSpeechTurn && !userMuted) {
          hadSpeechInput = true
          emit(mapOf("type" to "stt_partial", "text" to text))
        }
      }
      override fun onResults(results: Bundle?) {
        if (userMuted || !captureRunning || submittedSpeechTurn) return
        val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
        submitSpeechTurn(text.orEmpty())
      }
      override fun onError(error: Int) {
        if (submittedSpeechTurn || intentionallyClosed || userMuted) {
          Log.i(LOG_TAG, "speech_recognizer_error ignored code=$error (muted=$userMuted, submitted=$submittedSpeechTurn)")
          return
        }
        Log.w(LOG_TAG, "speech_recognizer_error code=$error hadSpeech=$hadSpeechInput")
        if (error == SpeechRecognizer.ERROR_NO_MATCH && hadSpeechInput) {
          val hint = "Tôi chưa nghe rõ"
          emit(mapOf("type" to "speech_hint", "text" to hint))
          speakPromptAndResume(hint)
          return
        }
        if (error == SpeechRecognizer.ERROR_NO_MATCH ||
            error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ||
            error == SpeechRecognizer.ERROR_CLIENT ||
            error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) {
          stopCapture(destroyRecognizer = true)
          if (!userMuted && !intentionallyClosed && webSocket != null) {
            mainHandler.removeCallbacks(retryCaptureRunnable)
            mainHandler.postDelayed(retryCaptureRunnable, 250)
          }
        } else {
          stopCapture(destroyRecognizer = true)
          emit(mapOf("type" to "error", "code" to "SPEECH_RECOGNITION_$error", "text" to "Không thể nhận diện giọng nói. Vui lòng kiểm tra mạng và Speech Services by Google."))
        }
      }
      override fun onEvent(eventType: Int, params: Bundle?) = Unit
    })
    speechRecognizer = recognizer
    return recognizer
  }

  private fun ensureSpeechRecognizer(): SpeechRecognizer? {
    val context = contextProvider() ?: return null
    if (!SpeechRecognizer.isRecognitionAvailable(context)) return null
    return try {
      getOrCreateSpeechRecognizer(context)
    } catch (error: Exception) {
      Log.w(LOG_TAG, "warmup_speech_recognizer_failed: ${error.message}")
      null
    }
  }

  private fun warmUpSpeechRecognizer() {
    mainHandler.post {
      if (intentionallyClosed || webSocket == null) return@post
      ensureSpeechRecognizer()
    }
  }

  private fun startCapture() {
    if (captureRunning || userMuted || intentionallyClosed || webSocket == null) return
    mainHandler.post {
      if (captureRunning || userMuted || intentionallyClosed || webSocket == null) return@post
      val context = contextProvider()
      if (context == null) {
        emit(mapOf("type" to "error", "code" to "SPEECH_CONTEXT_UNAVAILABLE", "text" to "Không thể khởi tạo nhận diện giọng nói."))
        return@post
      }
      if (!SpeechRecognizer.isRecognitionAvailable(context)) {
        emit(mapOf("type" to "error", "code" to "SPEECH_SERVICE_UNAVAILABLE", "text" to "Thiết bị chưa có Google Speech Services. Hãy cài hoặc cập nhật Speech Services by Google."))
        return@post
      }
      try {
        val recognizer = getOrCreateSpeechRecognizer(context)
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "vi-VN")
          .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
          .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
          .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false)
        captureRunning = true
        submittedSpeechTurn = false
        hadSpeechInput = false
        recognizer.startListening(intent)
        emit(mapOf("type" to "listening"))
        Log.i(LOG_TAG, "speech_recognizer_listening language=vi-VN")
      } catch (error: Exception) {
        captureRunning = false
        stopCapture(destroyRecognizer = true)
        if (!intentionallyClosed && !userMuted) emit(mapOf("type" to "error", "code" to "SPEECH_START_FAILED", "text" to (error.message ?: "Không thể khởi tạo nhận diện giọng nói.")))
      }
    }
  }

  private fun submitSpeechTurn(rawText: String) {
    val text = rawText.trim()
    if (text.isBlank() || submittedSpeechTurn || !captureRunning || userMuted) return
    if (INTERNAL_TOOL_TEXT.matches(text)) {
      Log.w(LOG_TAG, "ignored_internal_tool_transcript")
      stopCapture(destroyRecognizer = false)
      startCapture()
      return
    }
    submittedSpeechTurn = true
    stopCapture(destroyRecognizer = false)
    // Crisp falling ack chime (A5 -> E5) when speech turn is captured
    playChime(intArrayOf(880, 659), noteDurationMs = 60, amplitude = 0.65)
    Log.i(LOG_TAG, "speech_recognizer_final chars=${text.length}")
    emit(mapOf("type" to "stt", "text" to text))
    webSocket?.send(JSONObject().put("type", "listen").put("state", "detect").put("text", text).toString())
  }

  private fun sanitizeAssistantText(rawText: String): String? {
    val text = rawText.trim()
    if (text.isBlank() || text.equals("none", ignoreCase = true) || INTERNAL_TOOL_TEXT.matches(text)) {
      if (text.isNotBlank() && !text.equals("none", ignoreCase = true)) {
        Log.w(LOG_TAG, "ignored_internal_tool_tts")
      }
      return null
    }
    if (text.any { char -> char.code in 0x3400..0x9FFF || char.code in 0xF900..0xFAFF }) {
      Log.w(LOG_TAG, "blocked_non_vietnamese_tts")
      return "Robot chưa thể trả lời bằng tiếng Việt. Bạn vui lòng nói lại."
    }
    return text
  }

  private fun stopCapture(destroyRecognizer: Boolean = false) {
    captureRunning = false
    val recognizer = speechRecognizer
    if (destroyRecognizer) {
      speechRecognizer = null
    }
    // SpeechRecognizer must be cancelled and destroyed on Android's main
    // thread. WebSocket close callbacks can arrive on an OkHttp thread.
    mainHandler.post {
      if (destroyRecognizer) {
        recognizer?.runCatching { cancel(); destroy() }
      } else {
        recognizer?.runCatching { cancel() }
      }
    }
  }

  private fun clearPendingTtsState() {
    queuedTtsText.clear()
    activeChatUtterances.clear()
    activeTtsUtteranceId = null
    serverTtsStopped = false
    pendingGreetingText = null
    greetingUtteranceId = null
    promptUtteranceId = null
    pendingAnnouncementTexts.clear()
  }

  private fun speakPromptAndResume(text: String) {
    stopCapture(destroyRecognizer = true)
    mainHandler.removeCallbacks(retryCaptureRunnable)
    mainHandler.post {
      val engine = textToSpeech
      if (intentionallyClosed || userMuted || webSocket == null) return@post
      if (engine == null || !textToSpeechReady) {
        mainHandler.postDelayed(retryCaptureRunnable, 250)
        return@post
      }
      val utteranceId = "libot-prompt-${++utteranceSequence}"
      promptUtteranceId = utteranceId
      if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId) == TextToSpeech.ERROR) {
        promptUtteranceId = null
        mainHandler.postDelayed(retryCaptureRunnable, 250)
      }
    }
  }

  private fun handleUtteranceTerminal(
    utteranceId: String,
    isError: Boolean,
    interrupted: Boolean = false,
  ) {
    mainHandler.post {
      if (utteranceId.startsWith("libot-announcement-")) {
        announcementPromises.remove(utteranceId)?.resolve(null)
        return@post
      }
      val removedChat = activeChatUtterances.remove(utteranceId)
      if (isError && removedChat && !intentionallyClosed) {
        emit(mapOf("type" to "error", "code" to "ANDROID_TTS_PLAYBACK_FAILED", "text" to "Không thể phát giọng nói tiếng Việt."))
      }
      if (utteranceId == promptUtteranceId) {
        promptUtteranceId = null
        if (!intentionallyClosed && socketReady && webSocket != null && !userMuted) {
          suppressNextListeningCue = true
          startCapture()
        }
        return@post
      }
      if (utteranceId == greetingUtteranceId) {
        greetingUtteranceId = null
        drainQueuedTts()
        if (activeTtsUtteranceId == null && activeChatUtterances.isEmpty() && queuedTtsText.isEmpty()) {
          emit(mapOf("type" to "tts_finished"))
          if (!intentionallyClosed && socketReady && webSocket != null && !userMuted) {
            startCapture()
          }
        }
        return@post
      }
      if (utteranceId == activeTtsUtteranceId) {
        activeTtsUtteranceId = null
      }
      if (activeChatUtterances.isNotEmpty() && !intentionallyClosed) {
        emit(mapOf("type" to "tts_progress"))
      }
      drainQueuedTts()
      if (!interrupted || (activeTtsUtteranceId == null && activeChatUtterances.isEmpty() && queuedTtsText.isEmpty())) {
        resumeWhenTtsFinished()
      }
    }
  }

  private fun prepareNativeTts() {
    mainHandler.post {
      if (textToSpeech != null) return@post
      val context = contextProvider() ?: return@post
      var createdEngine: TextToSpeech? = null
      // Samsung's default TTS can accept a Vietnamese utterance yet produce no
      // audible output on some kiosk devices. Google Speech Services is already
      // the recognizer provider and is a more reliable Vietnamese TTS engine.
      val engine = TextToSpeech(context.applicationContext, { status ->
        mainHandler.post {
          if (status != TextToSpeech.SUCCESS) {
            clearPendingTtsState()
            if (!intentionallyClosed) {
              emit(mapOf("type" to "error", "code" to "ANDROID_TTS_INIT_FAILED", "text" to "Không thể khởi tạo giọng nói tiếng Việt trên thiết bị."))
              emit(mapOf("type" to "tts_finished"))
            }
            return@post
          }
          val languageStatus = (createdEngine ?: textToSpeech)?.setLanguage(Locale.forLanguageTag("vi-VN"))
            ?: TextToSpeech.ERROR
          if (languageStatus == TextToSpeech.LANG_MISSING_DATA || languageStatus == TextToSpeech.LANG_NOT_SUPPORTED) {
            clearPendingTtsState()
            if (!intentionallyClosed) {
              emit(mapOf("type" to "error", "code" to "ANDROID_TTS_VI_UNAVAILABLE", "text" to "Thiết bị chưa có giọng đọc tiếng Việt. Hãy cài dữ liệu tiếng Việt trong Speech Services by Google."))
              emit(mapOf("type" to "tts_finished"))
            }
            return@post
          }
          textToSpeechReady = true
          drainPendingTts()
        }
      }, GOOGLE_TTS_ENGINE)
      createdEngine = engine
      engine.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build(),
      )
      engine.setSpeechRate(1.0f)
      engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String) {
          mainHandler.post {
            if (!intentionallyClosed && !utteranceId.startsWith("libot-announcement-")) {
              emit(mapOf("type" to "tts_progress"))
            }
          }
        }
        override fun onDone(utteranceId: String) {
          handleUtteranceTerminal(utteranceId, isError = false, interrupted = false)
        }
        override fun onStop(utteranceId: String, interrupted: Boolean) {
          handleUtteranceTerminal(utteranceId, isError = false, interrupted = interrupted)
        }
        override fun onError(utteranceId: String, errorCode: Int) {
          handleUtteranceTerminal(utteranceId, isError = true, interrupted = false)
        }
        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String) {
          handleUtteranceTerminal(utteranceId, isError = true, interrupted = false)
        }
      })
      textToSpeech = engine
    }
  }

  private fun startNativeTts(rawText: String) {
    val text = rawText.trim()
    if (text.isBlank() || text.equals("none", ignoreCase = true)) return
    mainHandler.post {
      serverTtsStopped = false
      if (!textToSpeechReady) {
        queuedTtsText.addLast(text)
        prepareNativeTts()
        return@post
      }
      queuedTtsText.addLast(text)
      drainQueuedTts()
    }
  }

  private fun drainQueuedTts() {
    if (greetingUtteranceId != null) return
    val engine = textToSpeech
    if (engine == null || !textToSpeechReady) return

    while (queuedTtsText.isNotEmpty()) {
      val text = queuedTtsText.removeFirst()
      // Enqueue all arrived sentences with QUEUE_ADD so Google TTS pre-buffers
      // the next sentence while speaking the current one, eliminating multi-second gaps.
      stopCapture()
      val utteranceId = "libot-${++utteranceSequence}"
      val queueMode = if (activeChatUtterances.isEmpty()) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
      activeTtsUtteranceId = utteranceId
      activeChatUtterances.add(utteranceId)
      if (engine.speak(text, queueMode, null, utteranceId) == TextToSpeech.ERROR) {
        activeChatUtterances.remove(utteranceId)
        if (activeTtsUtteranceId == utteranceId) {
          activeTtsUtteranceId = null
        }
        if (!intentionallyClosed) emit(mapOf("type" to "error", "code" to "ANDROID_TTS_QUEUE_FAILED", "text" to "Không thể phát câu trả lời tiếng Việt."))
      }
    }
  }

  private fun drainPendingTts() {
    pendingGreetingText?.let { text ->
      pendingGreetingText = null
      speakGreetingText(text)
    }
    while (pendingAnnouncementTexts.isNotEmpty()) {
      val (text, promise) = pendingAnnouncementTexts.removeFirst()
      speakAnnouncementText(text, promise)
    }
    drainQueuedTts()
  }

  private fun speakGreetingText(text: String) {
    val engine = textToSpeech
    if (engine == null || !textToSpeechReady) {
      pendingGreetingText = text
      prepareNativeTts()
      return
    }
    stopCapture()
    val utteranceId = "libot-greeting-${++utteranceSequence}"
    greetingUtteranceId = utteranceId
    activeChatUtterances.add(utteranceId)
    if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId) == TextToSpeech.ERROR) {
      activeChatUtterances.remove(utteranceId)
      greetingUtteranceId = null
      if (!intentionallyClosed) emit(mapOf("type" to "error", "code" to "ANDROID_TTS_QUEUE_FAILED", "text" to "Không thể phát lời chào tiếng Việt."))
      emit(mapOf("type" to "tts_finished"))
    }
  }

  private fun finishTtsPlayback() {
    mainHandler.post {
      serverTtsStopped = true
      resumeWhenTtsFinished()
    }
  }

  private fun resumeWhenTtsFinished() {
    if (
      !serverTtsStopped ||
      activeChatUtterances.isNotEmpty() ||
      queuedTtsText.isNotEmpty() ||
      activeTtsUtteranceId != null
    ) {
      return
    }
    serverTtsStopped = false
    emit(mapOf("type" to "tts_finished"))
    if (!intentionallyClosed && socketReady && webSocket != null && !userMuted) {
      startCapture()
    }
  }

  private fun releaseAudio(onReleased: (() -> Unit)? = null) {
    userMuted = false
    mainHandler.removeCallbacks(retryCaptureRunnable)
    stopCapture(destroyRecognizer = true)
    mainHandler.post {
      val isSpeakingAnnouncement = activeTtsUtteranceId?.startsWith("libot-announcement-") == true
      if (!isSpeakingAnnouncement) {
        textToSpeech?.stop()
      }
      queuedTtsText.clear()
      activeChatUtterances.clear()
      if (!isSpeakingAnnouncement) {
        activeTtsUtteranceId = null
      }
      serverTtsStopped = false
      pendingGreetingText = null
      greetingUtteranceId = null
      promptUtteranceId = null
      onReleased?.invoke()
    }
  }
}
