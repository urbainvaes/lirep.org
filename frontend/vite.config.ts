import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
// The backend the dev server passes /api and /auth to (another one for
// tools/browse_stats.mjs, which runs its own).
const backend = process.env.LIREP_BACKEND ?? "http://127.0.0.1:8000";

// What every page shares is written once, in partials/: a line
// `<!--@include NAME-->` in a page stands for partials/NAME.html (the
// start and the end of the <head>, around the page's own title and
// description, and the site's header). `<!--@include header current=HREF-->`
// also marks the header's link to HREF as the current page.
function htmlPartials(): Plugin {
  const partial = (name: string) => readFileSync(resolve(__dirname, "partials", `${name}.html`), "utf8");
  return {
    name: "lirep-html-partials",
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html.replace(/^[ \t]*<!--@include ([a-z-]+)(?: current=(\S+))?-->\n/gm, (_line, name: string, current?: string) => {
          const content = partial(name);
          if (current === undefined) return content;
          const link = `<a href="${current}">`;
          if (!content.includes(link)) throw new Error(`partials/${name}.html has no link to ${current}`);
          return content.replace(link, `<a href="${current}" aria-current="page">`);
        }),
    },
  };
}

// The pages' inline scripts (the theme's bootstrap, before the first
// paint) are the only ones the site's Content-Security-Policy lets run
// besides its own files: by their hashes, which the build writes to
// csp-script-hashes.txt for deploy/run-local.sh to put in the header.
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

export default defineConfig({
  plugins: [htmlPartials(), cspScriptHashes()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": backend,
      "/auth": backend,
    },
  },
  // `vite preview` (a build, served as is: what tools/browse_stats.mjs uses,
  // so that edits made meanwhile don't reload its pages).
  preview: {
    host: "127.0.0.1",
    proxy: {
      "/api": backend,
      "/auth": backend,
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        profile: resolve(__dirname, "profile.html"),
        studies: resolve(__dirname, "studies.html"),
        study: resolve(__dirname, "study.html"),
        stats: resolve(__dirname, "stats.html"),
        stat: resolve(__dirname, "stat.html"),
        about: resolve(__dirname, "about.html"),
        changelog: resolve(__dirname, "changelog.html"),
        tutorial: resolve(__dirname, "tutorial.html"),
        // The tour, at /tour/: a page with a look of its own (src/tour.ts).
        "tour/index": resolve(__dirname, "tour/index.html"),
        practice: resolve(__dirname, "practice.html"),
        community: resolve(__dirname, "community.html"),
        players: resolve(__dirname, "players.html"),
        opening: resolve(__dirname, "opening.html"),
        browse: resolve(__dirname, "browse.html"),
        forum: resolve(__dirname, "forum.html"),
        games: resolve(__dirname, "games.html"),
        player: resolve(__dirname, "player.html"),
        "practice-session": resolve(__dirname, "practice-session.html"),
        "sign-in-error": resolve(__dirname, "sign-in-error.html"),
        "doc/index": resolve(__dirname, "doc/index.html"),
        "doc/studies": resolve(__dirname, "doc/studies.html"),
        "doc/stats": resolve(__dirname, "doc/stats.html"),
        "doc/expected-score": resolve(__dirname, "doc/expected-score.html"),
        "doc/suggested-moves": resolve(__dirname, "doc/suggested-moves.html"),
        "doc/practice": resolve(__dirname, "doc/practice.html"),
        "doc/bullet": resolve(__dirname, "doc/bullet.html"),
        "doc/practice-design": resolve(__dirname, "doc/practice-design.html"),
      },
    },
  },
});
