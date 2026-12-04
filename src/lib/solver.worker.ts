import { buildTables } from "@/game/solver";
import type { GameVariant } from "@/game/constants";

const scope = self as unknown as Worker;

scope.onmessage = (event: MessageEvent<GameVariant[]>) => {
  for (const variant of event.data) {
    const { tables } = buildTables(variant);
    scope.postMessage(
      { variant, tables },
      [tables.keys.buffer, tables.outcome.buffer, tables.plies.buffer],
    );
  }
};
