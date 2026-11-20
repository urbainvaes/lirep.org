// The app's background picture, chosen on its Profile tab: one of the
// site's own pictures (shared with the website: @web/backgroundPictures)
// or an https:// address of your own. Unlike the website's, it is the
// app's alone: kept on this device (under its own key, as the website and
// the app share their storage at the same address), not with the account.
// Applied at once, also by the inline script in index.html's <head>, so
// there is no flash; style.css lays it out.

import { applyBackground, isBackground } from "@web/backgroundPictures";

// Must match the inline script in index.html's <head>.
const KEY = "lirep-m-background";

export function background(): string {
  try {
    const kept = localStorage.getItem(KEY);
    return isBackground(kept) ? kept : "none";
  } catch {
    return "none";
  }
}

/** A choice on the Profile tab: applied at once, and kept on this device. */
export function setBackground(value: string): boolean {
  if (!isBackground(value)) return false;
  try {
    if (value === "none") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    // Blocked storage: the choice lasts until the app is closed.
  }
  applyBackground(value);
  return true;
}

applyBackground(background());
