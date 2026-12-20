import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Link2, Unlink } from "lucide-react-native";
import {
  mobileAuthService,
  type MobileDeviceCredentials,
} from "@/services/auth/mobileAuthService";
import { signalRClient } from "@/platform/realtime";
import { AppCard, AppText } from "@/shared/ui";
import { colors, radius, spacing } from "@/shared/theme";

export function RobotPairingCard(): React.ReactElement {
  const [pairedDevice, setPairedDevice] = useState<MobileDeviceCredentials | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void mobileAuthService.getStoredDevice().then(setPairedDevice);
  }, []);

  const handlePair = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const creds = await mobileAuthService.pairWithCode(codeInput);
      setPairedDevice(creds);
      setCodeInput("");
      setNotice(`Đã kết nối với ${creds.robotName}.`);
      try {
        await signalRClient.disconnect();
        await signalRClient.subscribeRobot(creds.robotId);
      } catch {
        // SignalR will reconnect automatically on next screen
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể kết nối với robot.");
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await mobileAuthService.clearPairing();
      setPairedDevice(null);
      await signalRClient.disconnect().catch(() => {});
      setNotice("Đã ngắt kết nối màn hình khỏi robot.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppCard style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Link2 size={18} color={colors.primary} />
          <AppText variant="subtitle" style={styles.title}>
            Kết nối với Robot
          </AppText>
        </View>
        {pairedDevice ? (
          <View style={styles.badge}>
            <AppText variant="caption" color={colors.success} style={styles.badgeText}>
              Đã kết nối
            </AppText>
          </View>
        ) : null}
      </View>

      {pairedDevice ? (
        <View style={styles.pairedBox}>
          <AppText variant="body" style={styles.robotName}>
            Robot: {pairedDevice.robotName}
          </AppText>
          <Pressable
            onPress={() => void handleDisconnect()}
            disabled={busy}
            style={({ pressed }) => [
              styles.disconnectBtn,
              pressed && styles.pressed,
            ]}
          >
            <Unlink size={15} color={colors.danger} />
            <AppText variant="caption" color={colors.danger} style={styles.disconnectText}>
              {busy ? "Đang ngắt..." : "Ngắt kết nối"}
            </AppText>
          </Pressable>
        </View>
      ) : (
        <View style={styles.pairForm}>
          <AppText variant="caption" color={colors.textSecondary}>
            Nhập mã kết nối 6 chữ số được cấp từ trang Quản lý Robot để liên kết màn hình này với robot.
          </AppText>
          <View style={styles.inputRow}>
            <TextInput
              value={codeInput}
              onChangeText={(t) => setCodeInput(t.replace(/\D/g, "").slice(0, 6))}
              placeholder="Ví dụ: 492817"
              placeholderTextColor={colors.textSecondary}
              keyboardType="number-pad"
              maxLength={6}
              style={styles.input}
            />
            <Pressable
              onPress={() => void handlePair()}
              disabled={busy || codeInput.length !== 6}
              style={({ pressed }) => [
                styles.connectBtn,
                (busy || codeInput.length !== 6) && styles.disabledBtn,
                pressed && styles.pressed,
              ]}
            >
              <AppText variant="caption" color="#ffffff" style={styles.connectBtnText}>
                {busy ? "Đang kết nối..." : "Kết nối"}
              </AppText>
            </Pressable>
          </View>
        </View>
      )}

      {error ? (
        <AppText variant="caption" color={colors.danger} style={styles.feedback}>
          {error}
        </AppText>
      ) : null}
      {notice ? (
        <AppText variant="caption" color={colors.success} style={styles.feedback}>
          {notice}
        </AppText>
      ) : null}
    </AppCard>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.md,
    padding: spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  title: {
    fontWeight: "600",
  },
  badge: {
    backgroundColor: "#dcfce7",
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeText: {
    fontWeight: "600",
  },
  pairedBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  robotName: {
    fontWeight: "600",
  },
  disconnectBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: "#fecaca",
    backgroundColor: "#fef2f2",
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  disconnectText: {
    fontWeight: "600",
  },
  pairForm: {
    gap: spacing.sm,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 3,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  connectBtn: {
    height: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  connectBtnText: {
    fontWeight: "600",
  },
  disabledBtn: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.85,
  },
  feedback: {
    marginTop: spacing.xs,
  },
});
