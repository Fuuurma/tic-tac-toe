export interface BoardSnapshot {
  board: readonly (string | null)[];
  winningCombination: readonly [number, number, number] | null;
}

export type BoardCue = "place" | "vanish" | "win";

export function deriveBoardCues(
  previous: BoardSnapshot | null,
  next: BoardSnapshot,
): BoardCue[] {
  if (previous === null) return [];
  if (previous.winningCombination === null && next.winningCombination !== null) {
    return ["win"];
  }
  if (next.winningCombination !== null) return [];

  let added = 0;
  let removed = 0;
  let replaced = 0;
  for (let index = 0; index < next.board.length; index += 1) {
    const before = previous.board[index] ?? null;
    const after = next.board[index] ?? null;
    if (before === after) continue;
    if (before === null) added += 1;
    else if (after === null) removed += 1;
    else replaced += 1;
  }

  if (replaced > 0) return [];
  if (added === 1 && removed === 0) return ["place"];
  if (added === 1 && removed === 1) return ["place", "vanish"];
  return [];
}

interface Tone {
  frequency: number;
  offset: number;
  duration: number;
  type: OscillatorType;
  gain: number;
}

const CUE_TONES: Record<BoardCue, readonly Tone[]> = {
  place: [{ frequency: 660, offset: 0, duration: 0.09, type: "sine", gain: 0.08 }],
  vanish: [{ frequency: 330, offset: 0, duration: 0.14, type: "triangle", gain: 0.06 }],
  win: [
    { frequency: 523.25, offset: 0, duration: 0.14, type: "sine", gain: 0.09 },
    { frequency: 659.25, offset: 0.11, duration: 0.14, type: "sine", gain: 0.09 },
    { frequency: 783.99, offset: 0.22, duration: 0.22, type: "sine", gain: 0.09 },
  ],
};

type AudioContextConstructor = new () => AudioContext;

let audioContext: AudioContext | null = null;

export function resetGameSoundForTests(): void {
  audioContext = null;
}

function audioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  const safariWindow = window as Window & {
    webkitAudioContext?: AudioContextConstructor;
  };
  return window.AudioContext ?? safariWindow.webkitAudioContext ?? null;
}

function getAudioContext(): AudioContext | null {
  if (audioContext !== null) return audioContext;
  const Ctor = audioContextConstructor();
  if (Ctor === null) return null;
  try {
    audioContext = new Ctor();
    return audioContext;
  } catch {
    return null;
  }
}

function resumeIfSuspended(context: AudioContext): void {
  if (context.state !== "suspended") return;
  try {
    const resumed = context.resume();
    if (resumed && typeof resumed.catch === "function") {
      resumed.catch(() => undefined);
    }
  } catch {
    return;
  }
}

function scheduleTone(context: AudioContext, tone: Tone, start: number): void {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const end = start + tone.duration;
  oscillator.type = tone.type;
  oscillator.frequency.setValueAtTime(tone.frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(tone.gain, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(end + 0.02);
}

export function playBoardCues(cues: readonly BoardCue[]): void {
  if (cues.length === 0) return;
  const context = getAudioContext();
  if (context === null) return;
  resumeIfSuspended(context);

  let start: number;
  try {
    start = context.currentTime + 0.01;
  } catch {
    return;
  }

  for (const cue of cues) {
    for (const tone of CUE_TONES[cue]) {
      try {
        scheduleTone(context, tone, start + tone.offset);
      } catch {
        continue;
      }
    }
  }
}
