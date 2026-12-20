import { describe, expect, it } from "vitest";
import { deriveServerEndpoints, parseEnv, validateAndFormatUrl } from "../env";

describe("env configuration and validation (src/config/env.ts)", () => {
  it("accepts a valid server URL and normalizes trailing /api and slashes", () => {
    expect(validateAndFormatUrl("http://192.168.1.8:5205/api/")).toBe(
      "http://192.168.1.8:5205",
    );
    expect(validateAndFormatUrl("https://libbot.example.com/api///")).toBe(
      "https://libbot.example.com",
    );

    const env = parseEnv({
      NODE_ENV: "development",
      EXPO_PUBLIC_SERVER_URL: "http://192.168.1.8:5205",
    });
    expect(env.isMock).toBe(false);
    expect(env.serverUrl).toBe("http://192.168.1.8:5205");
    expect(env.apiBaseUrl).toBe("http://192.168.1.8:5205/api");
    expect(env.signalRUrl).toBe("http://192.168.1.8:5205/robotHub");
    expect(env.voiceWsUrl).toBe("ws://192.168.1.8:8000/ws/voice");
  });

  it("derives wss Voice URL from an HTTPS server URL", () => {
    const endpoints = deriveServerEndpoints("https://libbot.example.com");
    expect(endpoints).toEqual({
      serverUrl: "https://libbot.example.com",
      apiBaseUrl: "https://libbot.example.com/api",
      signalRUrl: "https://libbot.example.com/robotHub",
      voiceWsUrl: "wss://libbot.example.com:8000/ws/voice",
    });
  });

  it("throws an error in production when EXPO_PUBLIC_SERVER_URL is missing", () => {
    expect(() => {
      parseEnv({
        NODE_ENV: "production",
      });
    }).toThrow(/EXPO_PUBLIC_SERVER_URL/);
  });

  it("throws an error in production when EXPO_PUBLIC_SERVER_URL is invalid", () => {
    expect(() => {
      parseEnv({
        NODE_ENV: "production",
        EXPO_PUBLIC_SERVER_URL: "not-a-valid-url",
      });
    }).toThrow(/không hợp lệ/);
  });

  it("enables mock mode in development when no server URL is configured", () => {
    const devEnv = parseEnv({
      NODE_ENV: "development",
    });
    expect(devEnv.isMock).toBe(true);
    expect(devEnv.apiBaseUrl).toBeUndefined();
    expect(devEnv.isDev).toBe(true);
  });
});
