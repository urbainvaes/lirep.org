// In place of src/layout.ts in the tests (see ../load.mjs): what the
// modules under test use of it, without a page.

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export async function fetchMe(): Promise<{ authenticated: boolean }> {
  return { authenticated: false };
}

export function renderAuthArea(): void {}

export function renderSignedOut(): void {}
