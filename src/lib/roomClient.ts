import { RoomSocket } from "@fuurma/online-client";
import type { RoomSocketOptions } from "@fuurma/online-client";

/**
 * The shared SDK socket with this game's storage prefixes, so persisted reconnect and
 * slot tokens keep their keys.
 */

export const ROOM_TOKEN_PREFIX = "tictactoe:room-token:";
export const ROOM_SLOT_TOKEN_PREFIX = "tictactoe:room-slot-token:";

export class RoomClient extends RoomSocket {
  constructor(opts: RoomSocketOptions) {
    super({
      ...opts,
      tokenPrefix: opts.tokenPrefix ?? ROOM_TOKEN_PREFIX,
      slotTokenPrefix: opts.slotTokenPrefix ?? ROOM_SLOT_TOKEN_PREFIX,
    });
  }
}
