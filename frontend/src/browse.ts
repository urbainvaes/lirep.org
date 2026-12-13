import { api, checked, failure } from "./api";
import { applyBoardTheme } from "./board";
import { DEFAULT_EXPLORER_SETTINGS, type ExplorerSettings } from "./explorer";
import { escapeHtml, fetchMe, renderAuthArea } from "./layout";
import { observeMiniBoards } from "./miniBoard";
import {
  bindTitleScroll,
  cardBoardSpec,
  expectedResultHtml,
  splitStudyName,
  studyBadgeHtml,
  studySizeHtml,
  variationHtml,
} from "./studyCard";
import { studyFromFile, type ImportedStudy } from "./studyFile";
import { bindTip, tipFooterHtml, tipMascotHtml } from "./tips";
import { renderTreeViewer } from "./treeViewer";

// Browse (browse.html): standard openings, with their usual moves, to
// preview and import as studies. The list and the studies are static files
// (public/openings/, built from openings/*.pgn by
// tools/build_browse_openings.py); importing asks the server, which has the
// same openings, to create the study, with the Explorer settings its stats
// were calculated with and those stats. A preview is browse.html?o=<slug>.

interface BrowseOpening {
  slug: string;
  file: string;
  name: string;
  side: "white" | "black";
  eco: string;
  group: string; // White's first move, "1.e4"
  start: string[];
  mainLine: string[]; // after the start
  moves: number;
  lines: number;
  description: string;
}

// Their stats (stats.json, calculated by tools/browse_stats.mjs with the
// Stats page itself), by slug; an opening without any shows none.
interface BrowseStats {
  settings: Pick<ExplorerSettings, "source" | "database" | "minRating" | "speeds" | "leafValue" | "depth">;
  openings: Record<string, { winProbability: number; evalCp: number }>;
}

const OPENINGS_URL = "/openings/";

async function loadStats(): Promise<BrowseStats | null> {
  try {
    const res = await fetch(`${OPENINGS_URL}stats.json`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** "Expected score: Lichess, blitz games, 1600+; expected evaluation:
 * Stockfish, depth 16". */
function statsSettingsText(stats: BrowseStats): string {
  const { minRating, speeds, depth } = stats.settings;
  return `Expected results: Lichess's ${speeds.join(", ")} games${minRating ? ` rated ${minRating}+` : ""} for the replies and the score, Stockfish at depth ${depth} for the evaluation.`;
}

async function loadIndex(): Promise<BrowseOpening[]> {
  const [res] = checked(await api(`${OPENINGS_URL}index.json`));
  return (await res.json()).openings;
}

async function loadStudy(opening: BrowseOpening): Promise<ImportedStudy> {
  const [res] = checked(await api(OPENINGS_URL + opening.file));
  return studyFromFile(await res.text());
}

/** Creates the study in your studies, with the Explorer settings its stats
 * were calculated with and the stats themselves (the server's copy of the
 * openings, backend/app/data/browse-openings.json); returns its id. */
async function importOpening(opening: BrowseOpening): Promise<number> {
  const res = await api(`/api/browse/${encodeURIComponent(opening.slug)}/import`, { method: "POST" });
  checked(res);
  return (await res.json()).id;
}

const signInHref = () => `/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`;

/** The Import button (signed in) or a sign-in link, and where its outcome is said. */
function importHtml(opening: BrowseOpening, signedIn: boolean): string {
  return signedIn
    ? `<button class="btn btn-secondary" type="button" data-import="${opening.slug}">Import</button>`
    : `<a class="btn btn-secondary" href="${signInHref()}">Sign in to import</a>`;
}

function bindImports(root: HTMLElement, openings: BrowseOpening[], message: HTMLElement): void {
  root.querySelectorAll<HTMLButtonElement>("[data-import]").forEach((button) => {
    const opening = openings.find((o) => o.slug === button.dataset.import)!;
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const id = await importOpening(opening);
        button.textContent = "Imported";
        message.hidden = false;
        message.innerHTML = `Imported “${escapeHtml(opening.name)}” into your studies. <a href="/study.html?id=${id}">Open it</a>`;
      } catch (err) {
        button.disabled = false;
        message.hidden = false;
        message.textContent = failure("Could not import this opening.", err);
      }
    });
  });
}

function cardHtml(opening: BrowseOpening, signedIn: boolean, stats: BrowseStats | null): string {
  const result = stats?.openings[opening.slug];
  const caption = opening.start.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(" ");
  const href = `/browse.html?o=${encodeURIComponent(opening.slug)}`;
  return `
    <article class="study-card study-card--summary">
      <div class="study-card__header">
        <h3 title="${escapeHtml(opening.name)}"><span class="study-card__title-text"><a class="study-card__title-link" href="${href}">${escapeHtml(splitStudyName(opening.name).opening)}</a></span>${variationHtml(opening.name)}</h3>
        ${result ? `<span class="study-card__header-end">${studyBadgeHtml(result, opening.side)}</span>` : ""}
      </div>
      ${result ? expectedResultHtml(result, opening.side) : ""}
      <p class="study-card__meta browse-description">${escapeHtml(opening.description)}</p>
      <div class="study-card__line study-card__line--board">
        <div class="study-card__board" data-mini-board data-side="${opening.side}" data-start="${escapeHtml(opening.start.join(" "))}" data-main="${escapeHtml(opening.mainLine.join(" "))}"></div>
        <span class="study-card__caption" title="${escapeHtml(caption)}">${escapeHtml(caption)}</span>
      </div>
      <p class="study-card__meta"><span title="ECO codes">${escapeHtml(opening.eco)}</span> · ${studySizeHtml({ moves: opening.moves, lines: opening.lines })}</p>
      <div class="study-card__footer">
        <a class="btn btn-secondary" href="${href}">Preview</a>
        ${importHtml(opening, signedIn)}
      </div>
    </article>
  `;
}

function sideHtml(openings: BrowseOpening[], side: "white" | "black", signedIn: boolean, stats: BrowseStats | null): string {
  const mine = openings.filter((o) => o.side === side);
  const groups = [...new Set(mine.map((o) => o.group))];
  return `
    <section class="profile-section">
      <div class="profile-section__heading"><h2>Openings for ${side === "white" ? "White" : "Black"}</h2></div>
      <div class="opening-groups">
        ${groups
          .map(
            (group) => `
          <section class="opening-group">
            <h4>${side === "white" ? escapeHtml(group) : `Against ${escapeHtml(group)}`}</h4>
            <div class="studies-grid">${mine.filter((o) => o.group === group).map((o) => cardHtml(o, signedIn, stats)).join("")}</div>
          </section>`,
          )
          .join("")}
      </div>
    </section>
  `;
}

/** Shown with tips on (tips.ts): what the page's openings are, and what
 * their expected results were calculated with. */
function browseTipsHtml(stats: BrowseStats | null): string {
  return `
    <section class="tips tips-card" aria-label="Browse tips">
      ${tipMascotHtml("thinking")}
      <h2 class="tips-card__title">Standard openings</h2>
      <ul class="tips-card__list">
        <li>Standard openings, with their main line and usual variations, ready to import as a study and practise.</li>
        <li>Each starts at the opening's own position; import one, then add your own moves, or let the editor suggest more.</li>
        ${stats ? `<li>${escapeHtml(statsSettingsText(stats))}</li>` : ""}
      </ul>
      ${tipFooterHtml()}
    </section>
  `;
}

function renderList(main: HTMLElement, openings: BrowseOpening[], signedIn: boolean, stats: BrowseStats | null): void {
  main.innerHTML = `
    ${browseTipsHtml(stats)}
    <div id="browse-message" class="community-message" role="status" aria-live="polite" hidden></div>
    ${sideHtml(openings, "white", signedIn, stats)}
    ${sideHtml(openings, "black", signedIn, stats)}
  `;
  bindImports(main, openings, main.querySelector<HTMLElement>("#browse-message")!);
  bindTip(main.querySelector<HTMLElement>(".tips-card")!, "browse");
  bindTitleScroll(main);
  observeMiniBoards(main, cardBoardSpec);
}

async function renderPreview(main: HTMLElement, opening: BrowseOpening, signedIn: boolean, stats: BrowseStats | null): Promise<void> {
  const study = await loadStudy(opening);
  const footer = renderTreeViewer(
    main,
    {
      tree: study.tree,
      side: study.side,
      startNodeId: study.startNodeId,
      // The Explorer as the stats were calculated with, if they were.
      explorerSettings: { ...DEFAULT_EXPLORER_SETTINGS, ...study.explorerSettings, ...(stats?.settings ?? {}) },
      title: opening.name,
      bylineHtml: `${escapeHtml(opening.eco)} · <a class="community-owner" href="/browse.html">All openings</a>`,
      intro: "Click a move to jump there. This opening is read-only: import it to change it.",
    },
    signedIn,
  );
  footer.innerHTML = signedIn
    ? `<span id="import-message" class="opening-import-message" role="status" aria-live="polite"></span>
       <button id="import-btn" class="study-head__link" type="button">Import to my studies</button>`
    : `<a class="study-head__link" href="${signInHref()}">Sign in to import</a>`;
  const button = footer.querySelector<HTMLButtonElement>("#import-btn");
  const message = footer.querySelector<HTMLElement>("#import-message");
  button?.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const id = await importOpening(opening);
      button.textContent = "Imported";
      message!.innerHTML = `Added to your studies. <a href="/study.html?id=${id}">Open it</a>`;
    } catch (err) {
      button.disabled = false;
      message!.textContent = failure("Could not import this opening.", err);
    }
  });
}

async function init(): Promise<void> {
  const me = await fetchMe();
  renderAuthArea(me);
  const main = document.getElementById("browse-main");
  if (!main) return;
  try {
    const [openings, stats] = await Promise.all([loadIndex(), loadStats(), applyBoardTheme()]);
    const slug = new URLSearchParams(location.search).get("o");
    if (slug === null) return renderList(main, openings, me.authenticated, stats);
    const opening = openings.find((o) => o.slug === slug);
    if (!opening) {
      main.innerHTML = `<div class="empty-state"><p>There is no such opening.</p><a class="btn btn-secondary" href="/browse.html">All openings</a></div>`;
      return;
    }
    document.title = `${opening.name} · lirep.org`;
    await renderPreview(main, opening, me.authenticated, stats);
  } catch (err) {
    main.innerHTML = `<div class="empty-state"><p>${escapeHtml(failure("Could not load the openings.", err))}</p></div>`;
  }
}

init();
