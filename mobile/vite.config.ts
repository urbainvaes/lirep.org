import { createHash } from "node:crypto";
import { cpSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

// The mobile app, served at /m/ next to the website. It shares the
// website's logic (frontend/src, as "@web/…"): the board, the practice
// walk's tree helpers, the badges. Its libraries come from here only, so
// the shared modules don't bring a second copy of chess.js or chessground.
// As the website's (frontend/vite.config.ts). The page's inline script (the
// theme's bootstrap, before the first paint) is the only one the site's
// Content-Security-Policy lets run besides the app's own files: by its
// hash, which the build writes to csp-script-hashes.txt for
// deploy/run-local.sh to put in the header.
function cspScriptHashes(): Plugin {
  return {
    name: "lirep-csp-script-hashes",
    apply: "build",
    writeBundle(options, bundle) {
      const hashes = new Set<string>();
      for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !file.fileName.endsWith(".html")) continue;
        for (const [, script] of String(file.source).matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
          hashes.add(`'sha256-${createHash("sha256").update(script).digest("base64")}'`);
        }
      }
      writeFileSync(resolve(options.dir as string, "csp-script-hashes.txt"), `${[...hashes].sort().join(" ")}\n`);
    },
  };
}

// Stockfish, the website's own copy (frontend/public/engine), under /m/ too:
// the app's service worker only sees what is asked from there (public/sw.js),
// a worker's script and what it loads included, and so keeps it for offline.
function engineFiles(): Plugin {
  return {
    name: "lirep-engine-files",
    apply: "build",
    writeBundle(options) {
      cpSync(fileURLToPath(new URL("../frontend/public/engine", import.meta.url)), resolve(options.dir as string, "engine"), { recursive: true });
    },
  };
}

// What the dev server passes on: /api and /auth to the backend, the site's
// own files to the website's dev server. (Others than the usual ones for
// tools/tour, which runs its own.)
const backend = process.env.LIREP_BACKEND ?? "http://127.0.0.1:8000";
const website = process.env.LIREP_WEBSITE ?? "http://127.0.0.1:5173";

export default defineConfig({
  plugins: [cspScriptHashes(), engineFiles()],
  base: "/m/",
  resolve: {
    alias: { "@web": fileURLToPath(new URL("../frontend/src", import.meta.url)) },
    dedupe: ["chess.js", "@lichess-org/chessground"],
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    fs: { allow: [".."] },
    proxy: {
      "/api": backend,
      "/auth": backend,
      // The site's own files the app uses: its fonts and icons.
      "^/(fonts|icon-|apple-touch-icon|favicon)": website,
      // And Stockfish, which the build copies under /m/ (engineFiles).
      "^/m/engine/": { target: website, rewrite: (path) => path.replace(/^\/m/, "") },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
