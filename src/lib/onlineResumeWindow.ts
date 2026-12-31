export const ONLINE_RESUME_WINDOW_MS = 30_000;

export function isWithinResumeWindow(savedAt: number, now: number): boolean {
  if (!Number.isFinite(savedAt)) return false;
  return Math.abs(now - savedAt) <= ONLINE_RESUME_WINDOW_MS;
}
