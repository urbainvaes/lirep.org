import { api } from "./api";
import "./theme";
import { syncBadgePrefs } from "./badgePrefs";
import { syncBackground } from "./background";
import { syncBoardLook } from "./boardLook";
import { syncPalette } from "./palette";
import "./sourceLink";
import "./menu";
import "./headerAutoHide";
import "./tips";
import "./mobileHint";

export interface MeResponse {
  authenticated: boolean;
  username?: string;
  displayName?: string; // the pen name, if any, else the username
  title?: string | null;
  /** The account's preferences (badgePrefs.ts, palette.ts, background.ts, boardLook.ts). */
  preferences?: {
    badgeShine?: string;
    badgeIcons?: string;
    palette?: string;
    background?: string;
    backgroundPosition?: string;
    backgroundTransparency?: string;
    boardTheme?: string;
    pieceSet?: string;
  };
}

/** Safe in element content and in quoted attribute values: serializing
 * text escapes &, < and >, but not quotes, so those are escaped here. */
export function escapeHtml(value: string): string {
  const div = document.createElement("div");
  div.textContent = value;
  return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export async function fetchMe(): Promise<MeResponse> {
  let cached: MeResponse | null = null;
  try {
    const raw = sessionStorage.getItem("auth-state");
    if (raw) {
      cached = JSON.parse(raw) as MeResponse;
      renderAuthArea(cached);
    }
  } catch {
    // Storage may be unavailable; the API response remains authoritative.
  }

  try {
    const res = await api("/api/me");
    const data: MeResponse = await res.json();
    syncBadgePrefs(data.preferences);
    syncPalette(data.preferences);
    syncBackground(data.preferences);
    syncBoardLook(data.preferences);
    try {
      sessionStorage.setItem("auth-state", JSON.stringify(data));
    } catch {
      // Storage may be unavailable; continue with the API response.
    }
    return data;
  } catch {
    // A network error reaching our own backend (e.g. it's mid-restart, or a
    // brief connectivity blip) isn't evidence the session is invalid —
    // trust the last known state instead of flashing "Sign in" for
    // something transient. Only a real 200/401-style response from the
    // backend should ever say you're logged out.
    return cached ?? { authenticated: false };
  }
}

export function renderAuthArea(data: MeResponse): void {
  const authArea = document.getElementById("auth-area");
  if (!authArea) return;

  if (data.authenticated && data.username) {
    const name = data.displayName ?? data.username;
    authArea.innerHTML = `
      <a class="username" href="/profile.html" title="${escapeHtml(name)}" aria-label="Profile: ${escapeHtml(name)}">
        <span class="username__name">${escapeHtml(name)}</span>
        <svg class="username__icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>
      </a>
    `;
  } else {
    authArea.innerHTML = `<a class="btn btn-primary" href="/auth/login">Sign in</a>`;
  }
}

/** In place of a page that needs an account: `what` it is for, and Sign in. */
export function renderSignedOut(container: HTMLElement, what = "use Studies, Stats, and Practice"): void {
  container.innerHTML = `
    <div class="empty-state">
      <p>Sign in with your Lichess account to ${what}.</p>
      <a class="btn btn-primary" href="/auth/login">Sign in</a>
    </div>
  `;
}
