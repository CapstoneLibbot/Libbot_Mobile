import {
  useVoiceAgentSession,
  type UseVoiceAgentSessionOptions,
} from "./useVoiceAgentSession";

/** The kiosk has one voice transport: FastAPI Voice Agent over the LAN. */
export function useVoiceSession(options?: UseVoiceAgentSessionOptions) {
  return useVoiceAgentSession(options);
}
