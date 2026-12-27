# Tic Tac Toe Disappear

## Players and product value

The game is for people who want a quick strategy round on their own, on a shared device, or with a friend on another device. Players can start as guests. A three-mark limit — with variants for what happens past it: marks vanish, relocate anywhere, or slide one step — gives familiar tic-tac-toe a new decision on every turn, and the turn clock keeps the pace brisk. The trickier relocations can be rehearsed on the real board from the lobby before committing to a timed game. The value worth paying for would be a polished version of that experience with a reliable way to get into a round. [README](README.md) · [Game rules](ARCHITECTURE.md#game-rules)

## Player journeys

- **Learn the rule.** A first-time player can practice on the real board and see the oldest mark disappear. They can skip the lesson or replay it later from the lobby, and can rehearse one Move or Slide relocation from the game-options sheet before starting a timed game.
- **Play on this device.** A player can choose a computer difficulty or hand the same device to another person. The installed app supports local play offline.
- **Face the Rival.** A player can choose the adaptive computer opponent, which grows a little stronger after every win and a little weaker after every loss. Each rule variant keeps its own Rival level on the device, and the end-of-round line says where the next one stands.
- **Play online.** A guest can start Quick Match, create and share a room, or join directly from an invite. While searching or hosting, they can play the computer without losing their place. A brief disconnect leaves time to reconnect. When a connection fails, the player can see what happened and take the next available action.
- **Finish a round.** The board and interface show whose turn it is, which mark will disappear, and how the round ended. Players can see their saved record and start another round. An in-progress round on this device survives a page reload.
- **Correct a missed win.** After an ordinary local Vanish round, the solver review can offer one untimed retry from the position of the thrown win. The player finds a move that keeps the win, gets solver feedback, and returns to the unchanged result without a new lobby mode.
- **Practice missed wins.** Thrown Vanish wins found in a finished-game review are saved on the device as drills. The lobby offers the bank once it has entries, and each drill replays the exact position until the player finds a fastest win.
- **Browse the Match Archive.** Finished games are saved on this device, so a guest keeps them without an account. The Match Archive lists recent finished rounds with the players, the result, and when each was played.
- **Step through a round in the Replay Theater.** Any saved Vanish, Move, or Slide game can be replayed ply by ply on the real board, stepping forward and back through every mark, vanish, relocation, or slide.
- **Share a replay.** A finished game can be shared as a readable algebraic transcript, or as a `?replay=` link that opens the same round for whoever follows it.
- **Solve the daily puzzle.** Each day presents a Vanish position where X, to move, has a forced win in a few moves for the player to find.
- **Play the weekly championship.** Each week the lobby offers three Vanish positions to solve back to back, scoring each by how few moves the solve takes and saving the best completed set score on the device for that week.
- **Climb the AI gauntlet.** For each rule variant the lobby names the next computer tier to beat, marks the tiers already beaten, and starts that exact game in one tap; a win moves up a rung and beating Master completes the variant.
- **Create a challenge for a friend.** From Vanish game options, a guest can play both sides of an untimed position, undo or reset through vanished marks, and copy a `?puzzle=` link once the solver confirms a forced win for the side to move. Empty, finished and non-winning drafts are never offered as a link.
- **Open a shared challenge link.** A visitor who follows a `?puzzle=` link sees an offer to play the shared Vanish position against the Master AI on the side to move. A link that does not decode shows a calm note and the normal lobby instead.
- **Challenge a friend to beat your puzzle result.** After solving a shared puzzle, the player can send a `?puzzle=` link carrying their move count, and the friend sees that target before playing and whether they beat, tied or missed it after winning.

## Design and release bar

Keep the board dominant. Use concise language for status and recovery, and ensure translated copy fits on a small screen. Support keyboard interaction and reduced motion. [Design contract](DESIGN.md)

The preview becomes a release candidate once private rooms, Quick Match, and disconnect recovery are verified across two networks. [Release checklist](README.md#before-launch) · [Deployment guide](docs/DEPLOYMENT.md)

## Simplify first

Reuse the existing play modes, settings, and recovery actions. Keep secondary controls out of the board's way and keep guest play free of account setup. On a phone the default lobby shows at most three choices: Play now, Play a friend, and Daily puzzle. Play now starts the saved local computer game in one tap; Play a friend offers Same device or an online invite, explaining the reason instead when online play is unavailable. Every other mode and setup control (variants, clock, difficulty, Quick Match, room codes, gauntlet, More modes) stays reachable behind one muted Custom setup control rather than competing with the three journeys, and an invite link keeps its focused join flow. On desktop the lobby keeps its full setup stack, including the gauntlet row and the More modes disclosure in vs Computer. Prioritize helping players finish a round or recover from a failed connection before expanding the feature set.
