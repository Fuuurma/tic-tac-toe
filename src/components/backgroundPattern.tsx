import { useEffect, useRef } from "react";

let engineModule: typeof import("./backgroundPatternEngine") | null = null;
if (import.meta.env.MODE === "test") {
  engineModule = await import("./backgroundPatternEngine");
}

export function BackgroundPattern() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (engineModule) {
      return engineModule.mountBackgroundPattern(canvas);
    }
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void import("./backgroundPatternEngine").then(({ mountBackgroundPattern }) => {
      if (cancelled) return;
      dispose = mountBackgroundPattern(canvas);
    });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
