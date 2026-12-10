// Lirep's promotional page: what moves on it.
"use strict";

const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Calls `enter` (and `leave`) as `element` comes into view (and goes). */
function watch(element, enter, leave, threshold = 0.3) {
  const observer = new IntersectionObserver(
    ([entry]) => (entry.isIntersecting ? enter() : leave?.()),
    { threshold },
  );
  observer.observe(element);
  return observer;
}

// --- The bar at the top: more opaque once the page has scrolled ---------
const nav = $("#nav");
const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 40);
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

// --- Things appear as they come into view; siblings one after another ----
const revealer = new IntersectionObserver(
  (entries) => {
    entries.filter((e) => e.isIntersecting).forEach((entry, i) => {
      entry.target.style.setProperty("--d", `${i * 0.09}s`);
      entry.target.classList.add("in");
      revealer.unobserve(entry.target);
    });
  },
  { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
);
$$(".reveal").forEach((element) => revealer.observe(element));

// --- The recordings play while in view, like GIFs ------------------------
$$("video").forEach((video) => {
  if (still) {
    video.controls = true;
    return;
  }
  watch(video, () => void video.play().catch(() => (video.controls = true)), () => video.pause(), 0.35);
});

// --- The facts' numbers count up -----------------------------------------
$$("[data-count]").forEach((element) => {
  const target = Number(element.dataset.count);
  if (still || target < 2) return;
  element.textContent = "0";
  const observer = watch(element, () => {
    observer.disconnect();
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / 1100);
      element.textContent = String(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, undefined, 0.6);
});

// --- Bullet's clock: a minute running down, two seconds back per move ----
{
  const face = $("#clock-demo");
  const box = face.parentElement;
  let left = 60;
  let running = false;
  const draw = () => {
    face.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
    box.classList.toggle("low", left <= 10);
  };
  const tick = () => {
    if (!running) return;
    left -= 1;
    // A correct move now and then, less and less often: the run is lost in the end.
    if (left > 0 && Math.random() < 0.16 + left / 300) {
      left = Math.min(60, left + 2);
      box.classList.remove("plus");
      void box.offsetWidth;
      box.classList.add("plus");
    }
    if (left <= 0) left = 60;
    draw();
  };
  if (!still) {
    setInterval(tick, 420);
    watch(box, () => (running = true), () => (running = false));
  }
}

// --- Focus mode: without and with it, the picture cut where the handle is.
// Until it is touched it switches by itself, the Space key pressed each time.
{
  const compare = $("#compare");
  const range = $("#compare-range");
  const key = $("#focus-key");
  const set = (x) => compare.style.setProperty("--x", `${x}%`);
  let auto = !still;
  let focused = false;
  let timer = 0;
  const press = () => {
    key.classList.add("down");
    setTimeout(() => key.classList.remove("down"), 170);
    focused = !focused;
    // (Not to the very edge: the handle stays in sight, to be taken.)
    set(focused ? 3 : 97);
  };
  const take = () => {
    if (!auto) return;
    auto = false;
    clearInterval(timer);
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
    watch(compare, () => {
      if (!auto) return;
      clearInterval(timer);
      timer = setInterval(press, 2600);
    }, () => clearInterval(timer), 0.45);
  }
}

// --- The backgrounds: one after another, or the one clicked --------------
{
  const gallery = $("#gallery");
  const frames = $$(".gallery__frames img", gallery);
  const tabs = $$(".gallery__tabs button", gallery);
  const url = $("#gallery-url");
  const HOLD = 4500;
  let current = 0;
  let timer = 0;
  const show = (index) => {
    current = (index + frames.length) % frames.length;
    frames.forEach((frame, i) => frame.classList.toggle("on", i === current));
    tabs.forEach((tab, i) => {
      // (Off, then on: the bar under the tab starts again.)
      tab.classList.remove("on");
      tab.setAttribute("aria-selected", String(i === current));
    });
    void gallery.offsetWidth;
    tabs[current].classList.add("on");
    url.textContent = tabs[current].dataset.url;
  };
  const play = () => {
    clearInterval(timer);
    if (still) return;
    gallery.classList.add("playing");
    timer = setInterval(() => show(current + 1), HOLD);
  };
  const stop = () => {
    clearInterval(timer);
    gallery.classList.remove("playing");
  };
  gallery.style.setProperty("--hold", `${HOLD}ms`);
  tabs.forEach((tab, i) => tab.addEventListener("click", () => {
    show(i);
    play();
  }));
  show(0);
  watch(gallery, play, stop, 0.25);
}

// --- Every background picture, passing by in two rows --------------------
{
  const names = (
    "carina tetons dunes hong-kong-night autumn-forest rialto-sunset chamaeleon fuji grand-canyon paris " +
    "misty-conifers lighthouse milky-way-centre matterhorn sea-of-dunes shanghai-night beech-ferns breaking-wave " +
    "arch-dusk rainier utah-dunes new-york forest-road horizon milky-way-infrared swiss-alps hazy-dunes chicago " +
    "snowy-road seaside-cliffs arch-night lake-reflection valley-from-space rio foggy-pines green-cliff " +
    "italian-alps hong-kong-harbour ivy-woods rialto-waves moraine-lake shanghai-day autumn-pines arch-dawn arch-day"
  ).split(" ");
  const half = Math.ceil(names.length / 2);
  const fill = (row, list) => {
    // Twice over: the row slides by half its width, then starts again unseen.
    row.innerHTML = [...list, ...list]
      .map((name) => `<img src="assets/thumbs/${name}-thumb.webp" alt="" loading="lazy" width="176" height="110" />`)
      .join("");
  };
  fill($("#marquee-a"), names.slice(0, half));
  fill($("#marquee-b"), names.slice(half));
}

// --- Day and night: the picture the site would show at this hour ---------
{
  const hour = new Date().getHours();
  const phase = hour >= 21 || hour < 5 ? 3 : hour < 8 ? 0 : hour < 17 ? 1 : 2;
  $$("#daynight figure")[phase].classList.add("now");
}

// --- Rookie's tips, typed out ---------------------------------------------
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
  const face = $("#rookie-face");
  const where = $("#rookie-where");
  const text = $("#rookie-text");
  let index = 0;
  let timer = 0;
  let visible = false;
  const say = () => {
    const tip = TIPS[index % TIPS.length];
    index += 1;
    face.src = `assets/mascot/${tip.mood}.svg`;
    where.textContent = tip.where;
    if (still) {
      text.textContent = tip.text;
      return;
    }
    let shown = 0;
    const type = () => {
      if (!visible) return;
      shown += 1;
      text.textContent = tip.text.slice(0, shown);
      timer = setTimeout(shown < tip.text.length ? type : say, shown < tip.text.length ? 24 + Math.random() * 30 : 3800);
    };
    type();
  };
  if (still) say();
  else {
    watch($(".rookie__talk"), () => {
      if (visible) return;
      visible = true;
      say();
    }, () => {
      visible = false;
      clearTimeout(timer);
      index = Math.max(0, index - 1);
    }, 0.4);
  }
}

// --- Confetti at the end, as after a Bullet run that reaches it ----------
{
  const canvas = $("#confetti");
  const context = canvas.getContext("2d");
  let pieces = [];
  let frame = 0;
  const size = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  const burst = (count = 130) => {
    if (still) return;
    size();
    const width = canvas.clientWidth;
    for (let i = 0; i < count; i++) {
      pieces.push({
        x: Math.random() * width,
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
    const draw = () => {
      const height = canvas.clientHeight;
      context.clearRect(0, 0, canvas.clientWidth, height);
      pieces = pieces.filter((p) => p.y < height + 30);
      for (const p of pieces) {
        p.x += p.vx + Math.sin(p.y / 40) * 0.6;
        p.y += p.vy;
        p.angle += p.spin;
        context.save();
        context.translate(p.x, p.y);
        context.rotate(p.angle);
        context.globalAlpha = Math.min(1, (height - p.y) / 160 + 0.2);
        context.fillStyle = `hsl(${p.hue} 85% 62%)`;
        if (p.round) {
          context.beginPath();
          context.arc(0, 0, p.w / 2, 0, Math.PI * 2);
          context.fill();
        } else context.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        context.restore();
      }
      if (pieces.length) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  };
  let seen = false;
  watch($(".close__inner"), () => {
    if (seen) return;
    seen = true;
    burst();
  }, undefined, 0.5);
  $("#cta").addEventListener("mouseenter", () => burst(60));
  window.addEventListener("resize", size);
}
