import { RoomSocket } from "@fuurma/online-client";
import type { RoomEnvelope, RoomSocketOptions, RoomStatus } from "@fuurma/online-client";

/**
 * The shared SDK socket with this game's storage prefixes, so persisted reconnect and
 * slot tokens keep their keys.
 */

export const ROOM_TOKEN_PREFIX = "tictactoe:room-token:";
export const ROOM_SLOT_TOKEN_PREFIX = "tictactoe:room-slot-token:";

const HEARTBEAT_INTERVAL_MS = 5_000;

export class RoomClient extends RoomSocket {
  private downstreamMessageHandler: ((msg: RoomEnvelope) => void) | null = null;
  private downstreamStatusHandler: ((status: RoomStatus, detail?: string) => void) | null = null;
  private heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatPhase: "stopped" | "armed" | "awaiting" = "stopped";
  private suppressDisconnected = false;
  private suppressConnecting = false;

  constructor(opts: RoomSocketOptions) {
    super({
      ...opts,
      tokenPrefix: opts.tokenPrefix ?? ROOM_TOKEN_PREFIX,
      slotTokenPrefix: opts.slotTokenPrefix ?? ROOM_SLOT_TOKEN_PREFIX,
    });
    super.setMessageHandler((msg) => this.handleInbound(msg));
    super.setStatusHandler((status, detail) => this.handleStatus(status, detail));
  }

  setMessageHandler(handler: (msg: RoomEnvelope) => void): void {
    this.downstreamMessageHandler = handler;
    super.setMessageHandler((msg) => this.handleInbound(msg));
  }

  setStatusHandler(handler: (status: RoomStatus, detail?: string) => void): void {
    this.downstreamStatusHandler = handler;
    super.setStatusHandler((status, detail) => this.handleStatus(status, detail));
  }

  close(): void {
    this.stopHeartbeat();
    super.close();
  }

  closeForReconnect(): void {
    this.stopHeartbeat();
    super.closeForReconnect();
  }

  private handleInbound(msg: RoomEnvelope): void {
    if (msg.type === "pong") {
      if (this.heartbeatPhase !== "stopped") {
        this.heartbeatPhase = "armed";
      }
      return;
    }
    if (this.heartbeatPhase !== "stopped") {
      this.heartbeatPhase = "armed";
    }
    this.downstreamMessageHandler?.(msg);
  }

  private handleStatus(status: RoomStatus, detail?: string): void {
    if (status === "connected") {
      this.suppressConnecting = false;
      this.startHeartbeat();
    } else {
      this.stopHeartbeat();
    }
    if (status === "disconnected" && this.suppressDisconnected) {
      return;
    }
    if (status === "connecting" && this.suppressConnecting) {
      return;
    }
    if (status === "disconnected" || status === "error") {
      this.suppressConnecting = false;
    }
    this.downstreamStatusHandler?.(status, detail);
  }

  private startHeartbeat(): void {
    this.heartbeatPhase = "armed";
    this.scheduleHeartbeatTick();
  }

  private stopHeartbeat(): void {
    this.heartbeatPhase = "stopped";
    this.clearHeartbeatTimer();
  }

  private clearHeartbeatTimer(): void {
    if (this.heartbeatTimer !== null) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleHeartbeatTick(): void {
    this.clearHeartbeatTimer();
    this.heartbeatTimer = setTimeout(() => this.runHeartbeatTick(), HEARTBEAT_INTERVAL_MS);
    const timer = this.heartbeatTimer as unknown as { unref?: () => void };
    timer.unref?.();
  }

  private runHeartbeatTick(): void {
    this.heartbeatTimer = null;
    if (this.heartbeatPhase === "stopped") {
      return;
    }
    if (this.heartbeatPhase === "awaiting") {
      this.recycleStaleSocket();
      return;
    }
    this.send({ type: "ping" });
    this.heartbeatPhase = "awaiting";
    this.scheduleHeartbeatTick();
  }

  private recycleStaleSocket(): void {
    this.stopHeartbeat();
    this.suppressConnecting = true;
    this.suppressDisconnected = true;
    this.downstreamStatusHandler?.("reconnecting");
    try {
      this.closeForReconnect();
    } finally {
      this.suppressDisconnected = false;
    }
    void this.connect().catch(() => undefined);
  }
}
