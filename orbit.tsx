import { useLayoutEffect, useRef } from "react";
import {
  Home,
  LayoutDashboard,
  Bot,
  FolderGit2,
  Columns3,
  History,
  ChartNoAxesCombined,
  Settings,
  Cpu,
  BookOpen,
  Layers,
} from "lucide-react";
import "./orbit.css";
export const pages = [
  "Panel",
  "Agentes",
  "Proyectos",
  "Tareas",
  "Historial",
  "Analíticas",
  "Ajustes",
  "IA local",
  "Skills",
  "Espacios",
  "Inicio",
];
const icons = [
  LayoutDashboard,
  Bot,
  FolderGit2,
  Columns3,
  History,
  ChartNoAxesCombined,
  Settings,
  Cpu,
  BookOpen,
  Layers,
  Home,
];
export function DestinationIcon({
  Icon,
  size,
}: {
  Icon: typeof Home;
  size: number;
}) {
  return (
    <Icon size={size} aria-hidden="true">
      {Icon === Columns3 && (
        <>
          <rect
            className="alz-ticket"
            x="4"
            y="6"
            width="4"
            height="7"
            rx="1"
            fill="currentColor"
            stroke="none"
          />
          <path className="alz-done" d="M6 12l4 4 8-9" />
        </>
      )}
      {Icon === Cpu && <path className="alz-scan" d="M12 7v10" />}
      {Icon === ChartNoAxesCombined && (
        <circle
          className="alz-dot"
          cx="2"
          cy="15"
          r="2.5"
          fill="currentColor"
          stroke="none"
        />
      )}
      {Icon === BookOpen &&
        [0, 1].map((leaf) => (
          <path
            key={leaf}
            className="alz-leaf"
            d="M12 5Q15 1 21 3V18Q15 17 12 21Z"
          />
        ))}
    </Icon>
  );
}

const order = [10, 1, 7, 8, 2, 5, 6];
let slotX = 1,
  slotY = 0.48;
export function Orbit({
  page,
  go,
  disabled,
  tasks,
}: {
  page: number;
  go: (i: number) => void;
  disabled?: (i: number) => boolean;
  tasks?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const idx = order.indexOf(page);
    return mountOrbit(ref.current!, idx < 0 ? 0 : idx, () => go(10));
  }, [page]);
  return (
    <nav ref={ref} className="alz-orbit" aria-label="Navegación principal">
      <div id="orbit-veil" />
      <div id="orbit-plane">
        <div id="orbit-dock">
          <button
            id="orbit-hub"
            type="button"
            aria-label="Abrir navegación"
            title="Órbita · Clic para abrir · Doble clic para Inicio · Arrastra para mover"
          >
            <img draggable={false} src="./agentlazo-logo.svg" alt="" />
          </button>
          <div id="orbit-ring">
            <svg
              id="orbit-track"
              viewBox="-245 -245 490 490"
              aria-hidden="true"
            />
            <div className="alz-orbit-buttons">
              {order.map((i) => (
                <button
                  type="button"
                  key={i}
                  className="orb"
                  data-destination={i}
                  aria-label={pages[i]}
                  aria-current={page === i ? "page" : undefined}
                  disabled={disabled?.(i)}
                  onClick={() => {
                    if (page !== i) go(i);
                  }}
                >
                  <DestinationIcon Icon={icons[i]} size={26} />
                  {(i === 1 || i === 3) && !!tasks && <small>{tasks}</small>}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div id="orbit-hint" hidden />
      </div>
    </nav>
  );
}
function mountOrbit(body: HTMLElement, selected: number, onHome: () => void) {
  const controller = new AbortController(),
    { signal } = controller;
  const $ = (s: string) => body.querySelector<HTMLElement>(s)!;
  const hub = $("#orbit-hub"),
    dock = $("#orbit-dock"),
    ring = $("#orbit-ring"),
    tip = $("#orbit-hint");
  const buttons = Array.from(body.querySelectorAll<HTMLButtonElement>(".orb"));
  buttons.forEach((b, i) => {
    b.onpointerenter = () => light(i);
    b.onpointerleave = () => light(-1);
    b.onfocus = () => light(i);
    b.onblur = () => light(-1);
    b.addEventListener(
      "click",
      () => {
        toggle(false);
        hub.focus({ preventScroll: true });
        proximity(true);
      },
      { signal },
    );
  });
  const pi = Math.PI,
    N = order.length,
    wrap = (n: number) => ((n % N) + N) % N,
    xy = (r: number, a: number) => [r * Math.cos(a), r * Math.sin(a)],
    clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b)),
    reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let x = 0,
    y = 0,
    z = 1,
    theta = 0,
    half = 0,
    step = 0,
    corners = false,
    count = 5,
    opened = false,
    offset = selected,
    goal = selected,
    anim = 0,
    turn = 0,
    delay = 0;
  const radius = 150;
  type Point = { id: number; x: number; y: number };
  let drag:
    (Point & { dx: number; dy: number; open: boolean; moved: boolean }) | null =
    null;
  let spin: (Point & { last: number; moving: boolean }) | null = null,
    away = true,
    hideTimer = 0,
    closeTimer = 0;
  function snap(px: number, py: number) {
    const W = innerWidth,
      H = innerHeight,
      m = 44;
    z = Math.min(1, W / 520, H / 520);
    z = Math.max(0.56, z);
    const left = px < W / 2,
      top = py < H / 2,
      dx = Math.min(px, W - px),
      dy = Math.min(py, H - py);
    const side = dx < dy,
      lim = 216 * z + 6;

    corners = dx < lim && dy < lim;
    x = corners || side ? (left ? m : W - m) : clamp(px, lim, W - lim);
    y = corners || !side ? (top ? m : H - m) : clamp(py, lim, H - lim);
    theta = corners
      ? Math.atan2(top ? 1 : -1, left ? 1 : -1)
      : side
        ? left
          ? 0
          : pi
        : top
          ? pi / 2
          : -pi / 2;
    half = corners ? pi / 4 : pi / 2;
    count = corners ? 3 : 5;
    step = (2 * half) / count;
    place();
    const from = theta - half,
      to = theta + half;
    // Extend every circle past the viewport, even when the dock is scaled.
    const track = body.querySelector<SVGSVGElement>("#orbit-track")!;
    track.replaceChildren();
    for (const r of [117, radius, 191]) {
      const pad = Math.asin((m + 3) / (z * r));
      const d =
        "M" +
        xy(r, from - pad) +
        " A" +
        r +
        " " +
        r +
        " 0 " +
        (2 * (half + pad) > pi ? 1 : 0) +
        " 1 " +
        xy(r, to + pad);
      for (const cls of [r === 117 ? "dots" : "rail", "grip"]) {
        const path = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "path",
        );
        path.setAttribute("d", d);
        path.setAttribute("class", cls);
        if (r === 191 && cls === "rail") path.style.opacity = ".22";
        track.append(path);
      }
    }
    const shift = 44 - 6.8 * z;
    dock.style.setProperty(
      "--restX",
      side ? (left ? -shift : shift) + "px" : "0px",
    );
    dock.style.setProperty(
      "--restY",
      side ? "0px" : (top ? -shift : shift) + "px",
    );
    paint();
  }
  function place() {
    body.classList.toggle("orbit-right",x>=innerWidth/2);
    dock.style.left = x + "px";
    dock.style.top = y + "px";
    dock.style.setProperty("--z", String(z));
    $("#orbit-veil").style.setProperty("--x", x + "px");
    $("#orbit-veil").style.setProperty("--y", y + "px");
  }
  function paint() {
    const mid = (count - 1) / 2;
    for (let i = 0; i < N; i++) {
      const k = wrap(i - offset + N / 2) - N / 2,
        abs = Math.abs(k),
        a = theta + k * step;
      const scale = clamp(mid + 1 - abs, 0, 1),
        b = buttons[i];
      const visible = scale > 0.001;
      b.hidden = !visible;
      b.style.display = visible ? "flex" : "none";
      b.tabIndex = visible && opened && abs <= mid + 0.01 ? 0 : -1;
      if (!visible) continue;
      const [u, v] = xy(radius, a);
      b.style.translate = u + "px " + v + "px";
      b.style.opacity = String(scale);
      b.style.transform = "scale(" + (0.4 + scale * 0.6) + ")";
      b.style.pointerEvents = opened && scale > 0.8 ? "auto" : "none";
    }
  }
  function light(i: number) {
    if (!opened || anim || turn || drag || spin) i = -1;

    buttons.forEach((b, j) => b.classList.toggle("lit", i === j));
    tip.hidden = i < 0;
    if (i >= 0) {
      const a = theta + (wrap(i - offset + N / 2) - N / 2) * step;

      tip.textContent = pages[order[i]];
      const num = document.createElement("small");
      num.textContent = String(i + 1).padStart(2, "0") + " / " + N;
      tip.append(num);
      const w = tip.offsetWidth / 2 + 6;
      const [u, v] = xy(
        203 + (Math.abs(Math.cos(a)) * w + 20 * Math.abs(Math.sin(a))) / z,
        a,
      );
      tip.style.left = clamp(x + u * z, w, innerWidth - w) + "px";
      tip.style.top = clamp(y + v * z, 26, innerHeight - 26) + "px";
    }
    paint();
  }
  function toggle(value: boolean) {
    stop();
    cancelSpin();
    opened = value;
    body.classList.toggle("open", opened);
    ring.inert = !opened;
    hub.setAttribute("aria-expanded", String(opened));
    hub.setAttribute(
      "aria-label",
      opened ? "Cerrar navegación" : "Abrir navegación",
    );
    schedule();
    if (!opened) {
      cancelAnimationFrame(anim);
      anim = 0;
      offset = goal;
      light(-1);
    }
    paint();
  }
  function rotate(dir: number) {
    if (spin || !opened || anim) return;
    animateTo(offset + dir, 315);
  }
  function animateTo(target: number, duration: number) {
    light(-1);
    const start = offset,
      dir = target - start;
    goal = target;
    if (reduce.matches) {
      offset = goal = wrap(goal);
      paint();
      return;
    }
    const t = performance.now();
    function frame(now: number) {
      const f = clamp((now - t) / duration, 0, 1);
      offset = start + dir * (0.5 - 0.5 * Math.cos(pi * f));
      paint();
      if (f < 1) anim = requestAnimationFrame(frame);
      else {
        anim = 0;
        offset = goal = wrap(goal);
        paint();
        const i = buttons.findIndex((b) => b.matches(":hover"));
        if (i >= 0) light(i);
      }
    }
    anim = requestAnimationFrame(frame);
  }
  function stop() {
    turn = 0;
    clearTimeout(delay);
    body.classList.remove("turning");
  }
  function auto(d: number) {
    if (turn === d) return;
    stop();
    if (!d || !opened || spin) return;
    turn = d;
    light(-1);
    body.classList.add("turning");
    function next() {
      if (turn !== d) return;
      rotate(d);
      delay = setTimeout(next, 500);
    }
    delay = setTimeout(next, 240);
  }
  function schedule() {
    clearTimeout(hideTimer);
    clearTimeout(closeTimer);
    body.classList.remove("idle");
    if (!away || spin || drag) return;
    if (opened) closeTimer = setTimeout(() => toggle(false), 4500);
    else hideTimer = setTimeout(() => body.classList.add("idle"), 2400);
  }
  function proximity(far: boolean) {
    if (away !== far) {
      away = far;
      schedule();
    }
  }
  function near(e: PointerEvent) {
    if (drag || spin) return;
    const ux = (e.clientX - x) / z,
      uy = (e.clientY - y) / z;
    proximity(Math.hypot(ux, uy) > (opened ? 260 : 90));
    if (!opened || e.pointerType !== "mouse") return;
    let d = 0;
    for (const sign of [-1, 1]) {
      const angle = theta + sign * half,
        along = ux * Math.cos(angle) + uy * Math.sin(angle);
      const edge =
        44 - sign * (uy * Math.cos(angle) - ux * Math.sin(angle)) * z;
      if (along >= 58 && along <= 229 && edge >= -1 && edge <= 32) d = sign;
    }
    auto(d);
  }
  function cancelSpin() {
    if (!spin) return;
    spin = null;
    body.classList.remove("spinning");
    offset = goal = wrap(Math.round(offset));
    paint();
  }
  function angleOf(e: PointerEvent) {
    return Math.atan2(e.clientY - y, e.clientX - x);
  }
  ring.onpointerdown = (e) => {
    if (
      !(e.target as Element).closest(".orb,.grip") ||
      e.button !== 0 ||
      spin ||
      drag
    )
      return;
    stop();
    proximity(false);
    if (anim) {
      cancelAnimationFrame(anim);
      anim = 0;
      offset = goal;
      paint();
    }
    e.preventDefault();
    hub.focus({ preventScroll: true });
    spin = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      last: angleOf(e),
      moving: false,
    };
  };
  addEventListener(
    "pointermove",
    (e) => {
      if (!spin || e.pointerId !== spin.id) return;
      if (!spin.moving) {
        if (Math.hypot(e.clientX - spin.x, e.clientY - spin.y) < 6) return;
        spin.moving = true;
        ring.setPointerCapture(e.pointerId);
        body.classList.add("spinning");
        light(-1);
      }
      const a = angleOf(e),
        delta = a - spin.last;
      spin.last = a;
      if (Math.hypot(e.clientX - x, e.clientY - y) < 48 * z) return;
      offset -= Math.atan2(Math.sin(delta), Math.cos(delta)) / step;
      paint();
    },
    { signal },
  );
  function finishSpin(e: PointerEvent) {
    if (!spin || e.pointerId !== spin.id) return;
    const moved = spin.moving;
    spin = null;
    body.classList.remove("spinning");
    if (moved) {
      animateTo(Math.round(offset), 160);
      proximity(Math.hypot(e.clientX - x, e.clientY - y) > 260 * z);
    }
  }
  addEventListener("pointerup", finishSpin, { signal });
  addEventListener("pointercancel", finishSpin, { signal });
  addEventListener("pointermove", near, { signal });
  function leave() {
    stop();
    proximity(true);
  }
  addEventListener(
    "blur",
    () => {
      cancelSpin();
      leave();
    },
    { signal },
  );
  document.addEventListener("pointerleave", leave, { signal });
  hub.onfocus = () => {
    if (hub.matches(":focus-visible")) proximity(false);
  };
  hub.onpointerdown = (e) => {
    if (e.button !== 0 || spin) return;
    proximity(false);
    stop();
    e.preventDefault();
    hub.focus({ preventScroll: true });
    hub.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      dx: x - e.clientX,
      dy: y - e.clientY,
      open: opened,
      moved: false,
    };
  };
  hub.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) {
      if (!drag.moved) {
        drag.moved = true;
        toggle(false);
        body.classList.add("dragging");
      }
    }
    if (drag.moved) {
      x = clamp(e.clientX + drag.dx, 38, innerWidth - 38);
      y = clamp(e.clientY + drag.dy, 38, innerHeight - 38);
      place();
    }
  };
  function drop(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const old = drag;
    drag = null;
    body.classList.remove("dragging");
    if (old.moved) {
      snap(x, y);
      remember();
      toggle(old.open);
    } else if (e.pointerType === "touch") {
      away = true;
      toggle(!opened);
    } else if (e.type === "pointerup") toggle(!opened);
  }
  hub.onpointerup = drop;
  hub.onpointercancel = drop;
  hub.onclick = (e) => {
    if (e.detail === 0) toggle(!opened);
  };
  hub.addEventListener("dblclick", (e) => {
    e.preventDefault();
    toggle(false);
    onHome();
  }, { signal });
  addEventListener(
    "wheel",
    (e) => {
      if (!opened || !body.contains(e.target as Node)) return;
      e.preventDefault();
      const dy = e.deltaY || e.deltaX;
      if (Math.abs(dy) > 0) {
        stop();
        rotate(Math.sign(dy));
      }
    },
    { passive: false, signal },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (!opened) return;
      if (e.key === "Escape") {
        toggle(false);
        return;
      }
      if (!body.contains(document.activeElement)) return;
      if (["ArrowRight", "ArrowDown", "ArrowUp", "ArrowLeft"].includes(e.key)) {
        e.preventDefault();
        stop();
        proximity(false);
        rotate(["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1);
        hub.focus();
      }
    },
    { signal },
  );
  addEventListener(
    "resize",
    () => {
      stop();
      cancelSpin();
      light(-1);
      snap(slotX * innerWidth, slotY * innerHeight);
    },
    { signal },
  );

  function remember() {
    slotX = x / innerWidth;
    slotY = y / innerHeight;
  }
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (opened && !body.contains(e.target as Node)) toggle(false);
    },
    { signal, capture: true },
  );
  snap(slotX * innerWidth, slotY * innerHeight);
  toggle(false);
  return () => {
    controller.abort();
    stop();
    clearTimeout(hideTimer);
    clearTimeout(closeTimer);
    cancelAnimationFrame(anim);
  };
}

