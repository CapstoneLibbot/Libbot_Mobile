import { describe, expect, it } from "vitest";
import { appSettingsSchema, getDefaultSettings } from "../types/settings.types";

describe("settingsValidation", () => {
  it("accepts valid http and https server URLs and normalizes trailing slashes and /api", () => {
    const parsed = appSettingsSchema.safeParse({
      serverUrl: "http://192.168.1.50:5205/api///",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.serverUrl).toBe("http://192.168.1.50:5205");
    }
  });

  it("rejects non-http server URL", () => {
    const parsed = appSettingsSchema.safeParse({
      serverUrl: "ftp://192.168.1.50:5205",
    });
    expect(parsed.success).toBe(false);
  });

  it("returns empty URL fallback when env is unset and valid timeout defaults", () => {
    const defaults = getDefaultSettings();
    expect(defaults.serverUrl).toBe("");
    expect(defaults.mobileIdleSeconds).toBeGreaterThanOrEqual(5);
    expect(defaults.voiceModalInactivitySeconds).toBeGreaterThanOrEqual(5);
    expect(defaults.voiceResponseTimeoutSeconds).toBeGreaterThanOrEqual(5);
    expect(defaults.feedbackIdleSeconds).toBeGreaterThanOrEqual(5);
  });

  it("validates timeout limits and coerces string numbers", () => {
    const parsed = appSettingsSchema.safeParse({
      serverUrl: "http://192.168.1.50:5205",
      mobileIdleSeconds: "120",
      voiceModalInactivitySeconds: "45",
      voiceResponseTimeoutSeconds: "25",
      feedbackIdleSeconds: "30",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.mobileIdleSeconds).toBe(120);
      expect(parsed.data.voiceModalInactivitySeconds).toBe(45);
      expect(parsed.data.voiceResponseTimeoutSeconds).toBe(25);
      expect(parsed.data.feedbackIdleSeconds).toBe(30);
    }
  });

  it("rejects timeout values below minimum limit", () => {
    const parsed = appSettingsSchema.safeParse({
      serverUrl: "http://192.168.1.50:5205",
      mobileIdleSeconds: 2,
    });
    expect(parsed.success).toBe(false);
  });
});
