// On a phone, a strip under the header, in the site's orange rather than
// the tips' blue: the mobile app (/m/, mobile/) is made for the phone,
// while openings are easier to create on a computer, here. Its ✕ hides it
// for good in this browser. Hidden in focus mode, as the header is.

const STORAGE_KEY = "mobile-hint";

/** A phone: a touch screen whose shorter side is a phone's, whichever way
 * it's held (a tablet's is 744px or more; a narrow window on a computer
 * has a mouse). */
function onPhone(): boolean {
  return window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600;
}

function dismissed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "off";
  } catch {
    return false;
  }
}

function installMobileHint(): void {
  const header = document.querySelector(".site-header");
  if (!header || document.getElementById("mobile-hint") || !onPhone() || dismissed()) return;
  const hint = document.createElement("aside");
  hint.id = "mobile-hint";
  hint.className = "mobile-hint";
  hint.setAttribute("aria-label", "The mobile app");
  hint.innerHTML = `
    <div class="mobile-hint__inner">
      <p class="mobile-hint__text">On a phone, use the <a class="mobile-hint__link" href="/m/">mobile app</a>, made for it. To create openings, come back to this website on a computer: it's easier there.</p>
      <button class="mobile-hint__close" type="button" aria-label="Hide" title="Hide">✕</button>
    </div>`;
  hint.querySelector(".mobile-hint__close")!.addEventListener("click", () => {
    hint.remove();
    try {
      localStorage.setItem(STORAGE_KEY, "off");
    } catch {
      // For this page view only.
    }
  });
  header.after(hint);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", installMobileHint);
} else {
  installMobileHint();
}
