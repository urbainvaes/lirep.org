// The tour (tour/index.html, at /tour/): the site in pictures, for someone
// who doesn't know it yet. This is what moves on it: what appears as the
// page scrolls, the recordings playing while in view, the picture of focus
// mode cut where its handle is, the backgrounds one after another, Rookie
// typing a tip, the confetti at the end. Its pictures of the site are
// public/tour's, taken by tools/tour.
//
// Someone who would rather nothing moved (prefers-reduced-motion) gets it
// all still: the recordings with their controls, nothing typed or sliding.

import { DAY_PHASES, PICTURES, dayPhase } from "./background";

const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => document.querySelector<T>(selector) as T;
const $$ = <T extends HTMLElement = HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)];

/** Calls `enter` (and `leave`) as `element` comes into view (and goes). */
function watch(element: Element, enter: () => void, leave?: () => void, threshold = 0.3): IntersectionObserver {
  const observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? enter() : leave?.()), { threshold });
  observer.observe(element);
  return observer;
}

// --- The ways in: to sign in, or for someone signed in, to their studies ---
void fetch("/api/me")
  .then((response) => (response.ok ? (response.json() as Promise<{ authenticated?: boolean }>) : null))
  .then((me) => {
    if (!me?.authenticated) return;
    for (const link of $$<HTMLAnchorElement>("[data-enter]")) {
      link.href = "/";
      (link.querySelector("b") as HTMLElement).textContent = "Your studies";
    }
    for (const note of $$("[data-signed-out]")) note.hidden = true;
  })
  .catch(() => {
    // No answer: the page stays as it is for someone signed out.
  });

// --- The bar at the top: more opaque once the page has scrolled -----------
{
  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 40);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

// --- Things appear as they come into view; neighbours one after another ---
{
  const revealer = new IntersectionObserver(
    (entries) => {
      entries
        .filter((entry) => entry.isIntersecting)
        .forEach((entry, i) => {
          (entry.target as HTMLElement).style.setProperty("--d", `${i * 0.09}s`);
          entry.target.classList.add("in");
          revealer.unobserve(entry.target);
        });
    },
    { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
  );
  for (const element of $$(".reveal")) revealer.observe(element);
}

// --- The recordings play while in view --------------------------------------
for (const video of $$<HTMLVideoElement>("video")) {
  if (still) video.controls = true;
  else {
    watch(
      video,
      () => void video.play().catch(() => (video.controls = true)),
      () => video.pause(),
      0.35,
    );
  }
}

// --- The site's own numbers, counted up -------------------------------------
for (const element of $$("[data-pictures]")) {
  element.textContent = String(PICTURES.length);
  if (element.dataset.count) element.dataset.count = String(PICTURES.length);
}
for (const element of $$("[data-count]")) {
  const target = Number(element.dataset.count);
  if (still || target < 2) continue;
  element.textContent = "0";
  const observer = watch(
    element,
    () => {
      observer.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 1100);
        element.textContent = String(Math.round(target * (1 - (1 - t) ** 3)));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    undefined,
    0.6,
  );
}

// --- Bullet's clock: a minute running down, two seconds back per move ------
if (!still) {
  const face = $("#clock-demo");
  const box = face.parentElement as HTMLElement;
  let left = 60;
  let running = false;
  window.setInterval(() => {
    if (!running) return;
    left -= 1;
    // A right move now and then, less and less often: the run is lost in the end.
    if (left > 0 && Math.random() < 0.16 + left / 300) {
      left = Math.min(60, left + 2);
      box.classList.remove("plus");
      void box.offsetWidth; // (so that the animation starts again)
      box.classList.add("plus");
    }
    if (left <= 0) left = 60;
    face.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    box.classList.toggle("low", left <= 10);
  }, 420);
  watch(box, () => (running = true), () => (running = false));
}

// --- Focus mode: the editor without and with it, one picture over the other,
// cut where the handle is. Until it is touched it switches by itself, the
// Space key in the heading pressed each time.
{
  const compare = $("#compare");
  const range = $<HTMLInputElement>("#compare-range");
  const key = $("#focus-key");
  const set = (x: number | string) => compare.style.setProperty("--x", `${x}%`);
  let auto = !still;
  let focused = false;
  let timer = 0;
  const press = () => {
    key.classList.add("down");
    window.setTimeout(() => key.classList.remove("down"), 170);
    focused = !focused;
    // (Not to the very edge: the handle stays in sight, to be taken.)
    set(focused ? 3 : 97);
  };
  const take = () => {
    if (!auto) return;
    auto = false;
    window.clearInterval(timer);
    compare.classList.remove("auto");
  };
  range.addEventListener("pointerdown", take);
  range.addEventListener("keydown", take);
  range.addEventListener("input", () => {
    take();
    set(range.value);
  });
  if (auto) {
    compare.classList.add("auto");
    set(97);
    watch(
      compare,
      () => {
        if (!auto) return;
        window.clearInterval(timer);
        timer = window.setInterval(press, 2600);
      },
      () => window.clearInterval(timer),
      0.45,
    );
  }
}

// --- The backgrounds: one after another, or the one clicked ----------------
{
  const HOLD_MS = 4500;
  const gallery = $("#gallery");
  const frames = $$(".gallery__frames img");
  const tabs = $$("#gallery .gallery__tabs button");
  const address = $("#gallery-url");
  let current = 0;
  let timer = 0;
  const show = (index: number) => {
    current = (index + frames.length) % frames.length;
    frames.forEach((frame, i) => frame.classList.toggle("on", i === current));
    tabs.forEach((tab, i) => {
      tab.classList.remove("on");
      tab.setAttribute("aria-selected", String(i === current));
    });
    void gallery.offsetWidth; // (off, then on: the bar under the tab starts again)
    tabs[current].classList.add("on");
    address.textContent = tabs[current].dataset.url ?? "";
  };
  const stop = () => {
    window.clearInterval(timer);
    gallery.classList.remove("playing");
  };
  const play = () => {
    stop();
    if (still) return;
    gallery.classList.add("playing");
    timer = window.setInterval(() => show(current + 1), HOLD_MS);
  };
  gallery.style.setProperty("--hold", `${HOLD_MS}ms`);
  tabs.forEach((tab, i) =>
    tab.addEventListener("click", () => {
      show(i);
      play();
    }),
  );
  show(0);
  watch(gallery, play, stop, 0.25);
}

// --- Every background picture the site has, passing by in two rows ---------
{
  // Mixed, rather than theme after theme as the site lists them.
  const names = [...PICTURES.map((picture) => picture.value), ...DAY_PHASES.map((phase) => `arch-${phase.phase}`)];
  const mixed = names.map((_, i) => names[(i * 7) % names.length]);
  const distinct = new Set(mixed).size === names.length ? mixed : names;
  const half = Math.ceil(distinct.length / 2);
  const fill = (row: HTMLElement, list: string[]) => {
    // Twice over: the row slides by half its width, then starts again unseen.
    row.innerHTML = [...list, ...list]
      .map((name) => `<img src="/backgrounds/${name}-thumb.webp" alt="" loading="lazy" width="176" height="110" />`)
      .join("");
  };
  fill($("#marquee-a"), distinct.slice(0, half));
  fill($("#marquee-b"), distinct.slice(half));
}

// --- Day and night: the picture the site would show at this hour -----------
{
  const now = DAY_PHASES.findIndex((phase) => phase.phase === dayPhase());
  $$("#daynight figure")[now]?.classList.add("now");
}

// --- Rookie's tips, typed out (the site's own, shortened) -------------------
{
  const TIPS = [
    {
      mood: "surprised",
      where: "On the Bullet page",
      text: "Reach the end of your preparation before the clock runs out: 1 minute, plus 2 seconds for each correct move.",
    },
    {
      mood: "happy",
      where: "On the studies page",
      text: "Create a study from scratch: name it, then play your moves and the replies you expect. It saves itself as you go.",
    },
    {
      mood: "wink",
      where: "On the Practice page",
      text: "The board shows a position from your study and asks for your move; the opponent's replies play themselves.",
    },
    {
      mood: "talking",
      where: "In the study editor",
      text: "One move of yours after each opponent's move: the opponent's replies can branch into as many variations as you like.",
    },
  ];
  const face = $<HTMLImageElement>("#rookie-face");
  const where = $("#rookie-where");
  const text = $("#rookie-text");
  let next = 0;
  let timer = 0;
  let inView = false;
  const say = () => {
    const tip = TIPS[next % TIPS.length];
    next += 1;
    face.src = `/mascot/${tip.mood}.svg`;
    where.textContent = tip.where;
    if (still) {
      text.textContent = tip.text;
      return;
    }
    let shown = 0;
    const type = () => {
      if (!inView) return;
      shown += 1;
      text.textContent = tip.text.slice(0, shown);
      // Letter after letter, then a while to read it before the next tip.
      timer = window.setTimeout(shown < tip.text.length ? type : say, shown < tip.text.length ? 24 + Math.random() * 30 : 3800);
    };
    type();
  };
  if (still) say();
  else {
    watch(
      $(".rookie__talk"),
      () => {
        if (inView) return;
        inView = true;
        say();
      },
      () => {
        // Out of view: the tip being typed starts again when back.
        inView = false;
        window.clearTimeout(timer);
        next = Math.max(0, next - 1);
      },
      0.4,
    );
  }
}

// --- Confetti at the end, as after a Bullet run that reaches it ------------
if (!still) {
  interface Piece {
    x: number;
    y: number;
    vx: number;
    vy: number;
    spin: number;
    angle: number;
    w: number;
    h: number;
    round: boolean;
    hue: number;
  }
  const canvas = $<HTMLCanvasElement>("#confetti");
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  let pieces: Piece[] = [];
  let frame = 0;
  const size = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  const draw = () => {
    const height = canvas.clientHeight;
    context.clearRect(0, 0, canvas.clientWidth, height);
    pieces = pieces.filter((piece) => piece.y < height + 30);
    for (const piece of pieces) {
      piece.x += piece.vx + Math.sin(piece.y / 40) * 0.6;
      piece.y += piece.vy;
      piece.angle += piece.spin;
      context.save();
      context.translate(piece.x, piece.y);
      context.rotate(piece.angle);
      context.globalAlpha = Math.min(1, (height - piece.y) / 160 + 0.2);
      context.fillStyle = `hsl(${piece.hue} 85% 62%)`;
      if (piece.round) {
        context.beginPath();
        context.arc(0, 0, piece.w / 2, 0, Math.PI * 2);
        context.fill();
      } else context.fillRect(-piece.w / 2, -piece.h / 2, piece.w, piece.h);
      context.restore();
    }
    if (pieces.length) frame = requestAnimationFrame(draw);
  };
  const burst = (count: number) => {
    size();
    for (let i = 0; i < count; i++) {
      pieces.push({
        x: Math.random() * canvas.clientWidth,
        y: -20 - Math.random() * 200,
        vx: (Math.random() - 0.5) * 2.4,
        vy: 2 + Math.random() * 3.2,
        spin: (Math.random() - 0.5) * 0.3,
        angle: Math.random() * Math.PI,
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 8,
        round: i % 3 === 0,
        hue: (i * 47) % 360,
      });
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  // Once, when the end comes into view; and a little on its button.
  const seen = watch(
    $(".close__inner"),
    () => {
      seen.disconnect();
      burst(130);
    },
    undefined,
    0.5,
  );
  $("#cta").addEventListener("mouseenter", () => burst(60));
  window.addEventListener("resize", size);
}
