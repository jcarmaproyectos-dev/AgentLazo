import { useCallback, useEffect, useRef, useState } from "react";

export const RESET_LAYOUT_EVENT = "agentlazo:reset-layout";

export function usePaneWidth(
  storageKey: string,
  initial: number,
  min: number,
  max: number,
): [number, (next: number) => void, () => void] {
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v)));
  const [width, setWidthState] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const n = raw ? Number(raw) : NaN;
      return Number.isFinite(n) ? clamp(n) : initial;
    } catch {
      return initial;
    }
  });

  const setWidth = useCallback(
    (next: number) => {
      const clamped = clamp(next);
      setWidthState(clamped);
      try {
        localStorage.setItem(storageKey, String(clamped));
      } catch {}
    },
    [storageKey, min, max],
  );

  const reset = useCallback(() => {
    setWidthState(initial);
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  }, [storageKey, initial]);

  useEffect(() => {
    const onReset = () => reset();
    window.addEventListener(RESET_LAYOUT_EVENT, onReset);
    return () => window.removeEventListener(RESET_LAYOUT_EVENT, onReset);
  }, [reset]);

  return [width, setWidth, reset];
}

export function ResizeHandle({
  side,
  onDelta,
  onReset,
  label,
}: {
  side: "left" | "right";
  onDelta: (dx: number) => void;
  onReset: () => void;
  label: string;
}) {
  const startX = useRef<number | null>(null);
  return (
    <div
      className={"alz-resizer alz-resizer-" + side}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={label + " (doble clic para restaurar)"}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        startX.current = e.clientX;
        e.currentTarget.setPointerCapture(e.pointerId);
        document.body.classList.add("alz-resizing");
      }}
      onPointerMove={(e) => {
        if (startX.current === null) return;
        const dx = e.clientX - startX.current;
        if (dx !== 0) {
          startX.current = e.clientX;
          onDelta(side === "left" ? dx : -dx);
        }
      }}
      onPointerUp={(e) => {
        if (startX.current === null) return;
        startX.current = null;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {}
        document.body.classList.remove("alz-resizing");
      }}
      onPointerCancel={() => {
        startX.current = null;
        document.body.classList.remove("alz-resizing");
      }}
      onDoubleClick={onReset}
    />
  );
}
