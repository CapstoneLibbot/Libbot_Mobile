import * as signalR from "@microsoft/signalr";
import { env } from "@/config/env";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import {
  RealtimeEventMap,
  RealtimeEventName,
  validateRealtimePayload,
} from "./realtimeEvents";

export type RealtimeCallback<T extends RealtimeEventName> = (
  payload: RealtimeEventMap[T],
) => void;

export class SignalRClient {
  private connection: signalR.HubConnection | null = null;
  private listeners: Map<string, Set<(raw: unknown) => void>> = new Map();
  private robotGroups = new Set<string>();
  private mapGroups = new Set<string>();
  private customHubUrl: string | null = null;
  private connectPromise: Promise<void> | null = null;

  setHubUrl(url: string | null): void {
    this.customHubUrl = url;
  }

  async reconnectWithUrl(newUrl: string): Promise<void> {
    this.customHubUrl = newUrl;
    if (this.connection) {
      try {
        await this.disconnect();
      } catch {
        // ignore disconnect error during reconnect
      }
    }
    await this.connect();
  }

  setConnectionForTesting(conn: signalR.HubConnection | null): void {
    this.connection = conn;
  }

  getConnection(): signalR.HubConnection | null {
    return this.connection;
  }

  async connect(): Promise<void> {
    if (this.connection?.state === signalR.HubConnectionState.Connected) return;
    if (this.connectPromise) return this.connectPromise;
    if (!env.apiBaseUrl && !env.signalRUrl) throw new Error("SignalR URL is not configured.");

    const hubUrl = this.getHubUrl();

    this.connectPromise = (async () => {
      const conn = new signalR.HubConnectionBuilder()
        .withUrl(hubUrl, {
          accessTokenFactory: () => mobileAuthService.getAccessToken(),
        })
        .withAutomaticReconnect()
        .build();

      this.connection = conn;
      this.attachListeners(conn);
      conn.onreconnected(async () => {
        for (const robotId of this.robotGroups) {
          try { await conn.invoke("SubscribeRobot", robotId); } catch { /* ignore */ }
        }
        for (const mapId of this.mapGroups) {
          try { await conn.invoke("SubscribeMap", mapId); } catch { /* ignore */ }
        }
      });

      try {
        await conn.start();
        for (const robotId of this.robotGroups) await conn.invoke("SubscribeRobot", robotId);
        for (const mapId of this.mapGroups) await conn.invoke("SubscribeMap", mapId);
      } catch (error) {
        if (this.connection === conn) {
          this.connection = null;
        }
        throw error;
      } finally {
        this.connectPromise = null;
      }
    })();

    return this.connectPromise;
  }

  async disconnect(): Promise<void> {
    if (!this.connection) return;

    await this.connection.stop();
    this.connection = null;
    this.listeners.clear();
    this.robotGroups.clear();
    this.mapGroups.clear();
  }

  on<T extends RealtimeEventName>(
    eventName: T,
    callback: RealtimeCallback<T>,
  ): () => void {
    const wrappedHandler = (rawPayload: unknown): void => {
      const validated = validateRealtimePayload(eventName, rawPayload);
      if (validated) {
        callback(validated);
      }
    };

    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set());
    }
    this.listeners.get(eventName)!.add(wrappedHandler);

    if (this.connection) {
      this.connection.on(eventName, wrappedHandler);
    }

    return () => {
      const set = this.listeners.get(eventName);
      if (set) {
        set.delete(wrappedHandler);
      }
      if (this.connection) {
        this.connection.off(eventName, wrappedHandler);
      }
    };
  }

  off<T extends RealtimeEventName>(
    eventName: T,
    callback?: (...args: unknown[]) => void,
  ): void {
    if (callback) {
      this.connection?.off(eventName, callback);
    } else {
      this.connection?.off(eventName);
      this.listeners.delete(eventName);
    }
  }

  async invoke(methodName: string, ...args: unknown[]): Promise<unknown> {
    if (!this.connection) {
      throw new Error("SignalR connection is not established.");
    }

    return this.connection.invoke(methodName, ...args);
  }

  async subscribeRobot(robotId: string): Promise<void> {
    if (!robotId) return;
    this.robotGroups.add(robotId);
    await this.connect();
    await this.connection!.invoke("SubscribeRobot", robotId);
  }

  async unsubscribeRobot(robotId: string): Promise<void> {
    this.robotGroups.delete(robotId);
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      await this.connection.invoke("UnsubscribeRobot", robotId);
    }
  }

  async subscribeMap(mapId: string): Promise<void> {
    if (!mapId) return;
    this.mapGroups.add(mapId);
    await this.connect();
    await this.connection!.invoke("SubscribeMap", mapId);
  }

  async unsubscribeMap(mapId: string): Promise<void> {
    this.mapGroups.delete(mapId);
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      await this.connection.invoke("UnsubscribeMap", mapId);
    }
  }

  private attachListeners(connection: signalR.HubConnection): void {
    for (const [eventName, handlers] of this.listeners) {
      for (const handler of handlers) connection.on(eventName, handler);
    }
  }

  private getHubUrl(): string {
    const configured = this.customHubUrl ?? env.signalRUrl ?? env.apiBaseUrl!;
    const url = new URL(configured);
    const path = url.pathname.replace(/\/$/, "");
    if (/\/robotHub$/i.test(path)) return url.toString().replace(/\/$/, "");
    url.pathname = path.replace(/\/(api|hubs)$/i, "") + "/robotHub";
    return url.toString().replace(/\/$/, "");
  }
}

export const signalRClient = new SignalRClient();
