import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useGlobalRobotActivity, useGlobalRobotUI } from "../hooks/useGlobalRobotActivity";

export function RobotBusyBanner({ hidden = false }: { hidden?: boolean }): React.ReactElement | null {
  const activity = useGlobalRobotActivity();
  const robotUI = useGlobalRobotUI();
  if (hidden || !activity) return null;

  return (
    <View style={styles.wrapper} pointerEvents="none">
      <View style={styles.card}>
        <View style={styles.dot} />
        <View style={styles.textCol}>
          <Text style={styles.title} numberOfLines={1}>
            {robotUI.title}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {robotUI.subtitle}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    top: 12,
    left: 16,
    right: 16,
    zIndex: 40,
    alignItems: "center",
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: 680,
    width: "100%",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FCD34D",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#D97706",
  },
  textCol: {
    flex: 1,
  },
  title: {
    fontSize: 13,
    fontWeight: "700",
    color: "#92400E",
  },
  subtitle: {
    fontSize: 12,
    color: "#B45309",
    marginTop: 1,
  },
});
