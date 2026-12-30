import { useCallback, useEffect, useRef, useState } from "react";
import "./launch-splash.css";

const MOTION = "(prefers-reduced-motion: reduce)";
const PLAY_MS = 2200;
const WATCHDOG_MS = 3000;
const SEEN = "agentlazo.launchSplashSeen";
const seenThisWindow = () => {
  try { return window.sessionStorage.getItem(SEEN) === "1"; }
  catch { return false; }
};

/**
 * An optional launch decoration; App mounts concurrently beneath it.
 * The GIF is the user's supplied 420x420 animation, served locally, with
 * its final held frame reached at 2.2 seconds. It contains no audio.
 */
export function LaunchSplash() {
  const [visible, setVisible] = useState(() => !seenThisWindow() && !window.matchMedia(MOTION).matches);
  const [ready, setReady] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const playbackTimer = useRef<number | null>(null);
  const finished = useRef(false);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    if (playbackTimer.current !== null) window.clearTimeout(playbackTimer.current);
    playbackTimer.current = null;
    setVisible(false);
  }, []);

  const onLoaded = useCallback(() => {
    if (finished.current || playbackTimer.current !== null) return;
    setReady(true);
    playbackTimer.current = window.setTimeout(finish, PLAY_MS);
  }, [finish]);

  useEffect(() => {
    // Session-local only: reopening the existing window or reloading it
    // must not replay the animation; a new application window plays again.
    try { window.sessionStorage.setItem(SEEN, "1"); } catch { /* file:// may deny storage */ }
  }, []);

  useEffect(() => {
    if (!visible) return;
    const motion = window.matchMedia(MOTION);
    const onMotionChange = () => { if (motion.matches) finish(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        finish();
        event.preventDefault();
      }
    };
    // Do not trap focus or prevent access to an urgent app control/dialog.
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && region.current &&
          !region.current.contains(event.target)) finish();
    };
    const watchdog = window.setTimeout(finish, WATCHDOG_MS);
    motion.addEventListener("change", onMotionChange);
    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    // Also cover a local cached load that may have completed before effects.
    if (image.current?.complete) {
      if (image.current.naturalWidth > 0) onLoaded();
      else finish();
    }
    onMotionChange();
    return () => {
      window.clearTimeout(watchdog);
      if (playbackTimer.current !== null) window.clearTimeout(playbackTimer.current);
      playbackTimer.current = null;
      motion.removeEventListener("change", onMotionChange);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  }, [visible, finish, onLoaded]);

  if (!visible) return null;
  return (
    <div className="launch-splash" role="region" aria-label="Inicio de AgentLazo" ref={region}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
        <defs>
          <filter id="launch-black" colorInterpolationFilters="sRGB">
            <feComponentTransfer>
              <feFuncR type="table" tableValues="0 0 .25 .375 .5 .625 .75 .875 1" />
              <feFuncG type="table" tableValues="0 0 .25 .375 .5 .625 .75 .875 1" />
              <feFuncB type="table" tableValues="0 0 0 .375 .5 .625 .75 .875 1" />
            </feComponentTransfer>
          </filter>
        </defs>
      </svg>
      {!ready && <span className="launch-splash-fallback" aria-hidden="true">AgentLazo</span>}
      <img
        ref={image}
        src="./agentlazo-splash.gif"
        alt="AgentLazo"
        className={ready ? "launch-splash-image is-ready" : "launch-splash-image"}
        draggable={false}
        onLoad={onLoaded}
        onError={finish}
      />
      <button type="button" className="launch-splash-skip" onClick={finish} title="Saltar (Esc)">
        Saltar animación
      </button>
    </div>
  );
}
