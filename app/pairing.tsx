import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { CheckCircle2, Link2, Server } from "lucide-react-native";
import { useMobileStore } from "@/core/state";
import { useSettingsStore } from "@/features/settings/state/useSettingsStore";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import { signalRClient } from "@/platform/realtime";
import { AppCard, AppText } from "@/shared/ui";
import { colors, radius, spacing } from "@/shared/theme";

export default function PairingGateScreen(): React.ReactElement {
  const pairingNotice = useMobileStore((s) => s.pairingNotice);
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const serverUrl = settings.serverUrl;

  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectedRobotName, setConnectedRobotName] = useState<string | null>(null);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(serverUrl);

  useEffect(() => {
    setServerUrlDraft(serverUrl);
  }, [serverUrl]);

  const handlePair = async () => {
    setBusy(true);
    setError(null);
    try {
      const creds = await mobileAuthService.pairWithCode(codeInput);
      setConnectedRobotName(creds.robotName);
      void signalRClient.subscribeRobot(creds.robotId).catch(() => {});
      setTimeout(() => {
        router.replace("/(mobile)/idle");
      }, 1400);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể kết nối với robot. Vui lòng kiểm tra mã và thử lại.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveServerUrl = () => {
    void updateSettings({ ...settings, serverUrl: serverUrlDraft.trim() });
    setShowServerConfig(false);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.screen}
    >
      <View style={styles.centerBox}>
        <AppCard style={styles.card}>
          {connectedRobotName ? (
            <View style={styles.successState}>
              <CheckCircle2 color={colors.success} size={48} />
              <AppText variant="heading" style={styles.title}>
                Đã kết nối với {connectedRobotName}
              </AppText>
              <AppText variant="body" color={colors.textSecondary} style={styles.subtitle}>
                Đang mở màn hình phục vụ bạn đọc...
              </AppText>
            </View>
          ) : (
            <>
              <View style={styles.header}>
                <View style={styles.iconCircle}>
                  <Link2 color={colors.primary} size={26} />
                </View>
                <AppText variant="heading" style={styles.title}>
                  Kết nối màn hình với Robot
                </AppText>
                <AppText variant="body" color={colors.textSecondary} style={styles.subtitle}>
                  Mở trang quản trị Robot và nhập mã kết nối 6 chữ số để gắn màn hình này với robot.
                </AppText>
              </View>

              {pairingNotice ? (
                <View style={styles.noticeBox}>
                  <AppText variant="caption" color={colors.warning}>
                    {pairingNotice}
                  </AppText>
                </View>
              ) : null}

              {error ? (
                <View style={styles.errorBox}>
                  <AppText variant="caption" color={colors.danger}>
                    {error}
                  </AppText>
                </View>
              ) : null}

              <TextInput
                value={codeInput}
                onChangeText={(t) => setCodeInput(t.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                placeholderTextColor={colors.textSecondary}
                keyboardType="number-pad"
                maxLength={6}
                autoFocus
                style={styles.codeInput}
              />

              <Pressable
                onPress={() => void handlePair()}
                disabled={busy || codeInput.length !== 6}
                style={({ pressed }) => [
                  styles.submitBtn,
                  (busy || codeInput.length !== 6) && styles.submitBtnDisabled,
                  pressed && styles.submitBtnPressed,
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <AppText variant="body" color="#FFFFFF" style={styles.submitText}>
                    Kết nối
                  </AppText>
                )}
              </Pressable>

              <Pressable
                onPress={() => setShowServerConfig((v) => !v)}
                style={styles.serverToggle}
              >
                <Server color={colors.textSecondary} size={14} />
                <AppText variant="caption" color={colors.textSecondary}>
                  Cấu hình địa chỉ máy chủ
                </AppText>
              </Pressable>

              {showServerConfig ? (
                <View style={styles.serverBox}>
                  <TextInput
                    value={serverUrlDraft}
                    onChangeText={setServerUrlDraft}
                    placeholder="http://103.72.96.219:5205"
                    placeholderTextColor={colors.textSecondary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.serverInput}
                  />
                  <Pressable onPress={handleSaveServerUrl} style={styles.serverSaveBtn}>
                    <AppText variant="caption" color="#FFFFFF" style={styles.submitText}>
                      Lưu
                    </AppText>
                  </Pressable>
                </View>
              ) : null}
            </>
          )}
        </AppCard>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.xl,
  },
  centerBox: {
    width: "100%",
    maxWidth: 460,
  },
  card: {
    padding: spacing.xl,
    gap: spacing.md,
  },
  header: {
    alignItems: "center",
    gap: spacing.xs,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  title: {
    textAlign: "center",
  },
  subtitle: {
    textAlign: "center",
  },
  noticeBox: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  errorBox: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  codeInput: {
    height: 56,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    textAlign: "center",
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: 10,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  submitBtn: {
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  submitBtnDisabled: {
    opacity: 0.45,
  },
  submitBtnPressed: {
    opacity: 0.85,
  },
  submitText: {
    fontWeight: "700",
  },
  serverToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingTop: spacing.xs,
  },
  serverBox: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
  },
  serverInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: 13,
  },
  serverSaveBtn: {
    height: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  successState: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
});
