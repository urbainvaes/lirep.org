import { api, sendJson, checked, failure } from "./api";
import { bindZoom, renderLanding } from "./landing";
import { escapeHtml, fetchMe, renderAuthArea } from "./layout";
import { studyFromFile } from "./studyFile";
import { bindTip, tipFooterHtml, tipMascotHtml } from "./tips";
import {
  bindStudyArchive,
  bindStudyDelete,
  bindStudyDuplicate,
  bindStudyReorder,
  bindTitleScroll,
  renderNewStudyCard,
  renderStudyCardWithActions,
  renderStudyGroups,
  setArchived,
  type StudyCardData,
} from "./studyCard";

// Import a Lirep study file (see studyFile.ts) as a new study, then open it.
// Whether each side shows its archived studies, remembered in this browser
// (the key without a side: from when one switch showed both).
const SHOW_ARCHIVED_KEY = "home-show-archived";

function savedShowArchived(side: "white" | "black"): boolean {
  try {
    return (localStorage.getItem(`${SHOW_ARCHIVED_KEY}-${side}`) ?? localStorage.getItem(SHOW_ARCHIVED_KEY)) === "1";
  } catch {
    return false;
  }
}

// After each side's title, when it has archived studies: the switch that
// shows them, at the end of its cards.
function showArchivedHtml(count: number, shown: boolean, side: "white" | "black"): string {
  if (!count) return "";
  return `<button class="study-switch opening-group__archived-switch" type="button" role="switch" aria-checked="${shown}"
    data-show-archived="${side}" title="Archived studies are kept, but off the Practice and Community pages: Restore brings one back, the bin deletes it for good">
    <span class="study-switch__track" aria-hidden="true"></span>Show archived (${count})</button>`;
}

/** Shown with tips on (tips.ts): how to make a first study. */
function homeTipsHtml(): string {
  return `
    <section class="tips tips-card" aria-label="Getting started">
      ${tipMascotHtml("happy")}
      <h2 class="tips-card__title">Getting started</h2>
      <ul class="tips-card__list">
        <li><strong>Create a study from scratch.</strong> The <em>New White study</em> and <em>New Black study</em> cards below open an empty board: name the study, then play your moves and the replies you expect. It saves itself as you go.</li>
        <li><strong>Start from a standard opening.</strong> <a href="/browse.html">Browse</a> lists the main openings, with their usual lines and their expected results: preview one, then <em>Import</em> it, with its stats, and make it yours by adding or changing moves.</li>
        <li><strong>Two openings are included by default.</strong> A new account starts with the Queen's Gambit, for White, and the Queen's Gambit Declined, for Black, from Browse, with their stats: the “Example opening” cards below. Feel free to change them or to remove them (archive or delete them).</li>
      </ul>
      ${tipFooterHtml()}
    </section>
  `;
}

function importStudyHtml(): string {
  return `
    <div class="study-import">
      <label class="btn btn-secondary study-import__btn">
        Import a study from a file
        <input id="study-import-file" type="file" accept=".json,application/json" hidden />
      </label>
      <span id="study-import-status" class="study-import__status" role="status" aria-live="polite"></span>
    </div>
  `;
}

function bindStudyImport(root: HTMLElement): void {
  const input = root.querySelector<HTMLInputElement>("#study-import-file");
  const status = root.querySelector<HTMLElement>("#study-import-status");
  if (!input || !status) return;
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    input.value = ""; // the same file can be chosen again after fixing it
    if (!file) return;
    status.classList.remove("study-import__status--error");
    status.textContent = "Importing…";
    try {
      const { games, ...study } = studyFromFile(await file.text());
      const res = await sendJson("/api/studies", "POST", study);
      if (!res.ok) {
        if (res.status === 401) throw new Error("Your session has expired. Please sign in again.");
        const detail = await res.json().then((body) => body.detail, () => null);
        throw new Error(typeof detail === "string" ? `The server refused this study: ${detail}.` : "The server refused this study.");
      }
      const created = await res.json();
      // The games, section by section in the file's order (a section is
      // created where its first game appears).
      const sections = [...new Set(games.map((g) => g.section))];
      for (const section of sections) {
        const gamesRes = await sendJson(`/api/studies/${created.id}/games`, "POST", { section, games: games.filter((g) => g.section === section).map(({ pgn, comment }) => ({ pgn, comment: comment ?? "" })) });
        if (!gamesRes.ok) throw new Error(`The study was created, but its games in "${section}" could not be added.`);
      }
      window.location.href = `/study.html?id=${created.id}`;
    } catch (err) {
      status.classList.add("study-import__status--error");
      status.textContent = err instanceof Error ? err.message : "Could not import this file.";
    }
  });
}

async function init(): Promise<void> {
  const me = await fetchMe();
  renderAuthArea(me);

  const grid = document.getElementById("home-studies-grid");
  if (!grid) return;

  if (!me.authenticated) {
    grid.innerHTML = renderLanding(false);
    bindZoom(grid);
    return;
  }

  let studies: StudyCardData[] = [];
  // Why the studies couldn't be loaded, if they couldn't: said above the
  // (then empty) lists, which keep the new-study action available.
  let loadFailure = "";
  try {
    const [res] = checked(await api("/api/studies"));
    studies = await res.json();
  } catch (err) {
    loadFailure = failure("Could not load your studies.", err);
  }

  const showArchived = { white: savedShowArchived("white"), black: savedShowArchived("black") };
  // Set up once the first render has defined `render`, and again after each.
  let enableReorder = (): void => {};
  const render = (): void => {
    const active = studies.filter((study) => !study.archived);
    const archived = (side: "white" | "black") => studies.filter((study) => study.archived && study.side === side);
    grid.innerHTML =
      homeTipsHtml() +
      (loadFailure ? `<div class="empty-state" role="alert"><p>${escapeHtml(loadFailure)}</p></div>` : "") +
      renderStudyGroups(
        active,
        renderStudyCardWithActions,
        "studies-grid",
        (side) => renderNewStudyCard(side) + (showArchived[side] ? archived(side).map(renderStudyCardWithActions).join("") : ""),
        (side) => showArchivedHtml(archived(side).length, showArchived[side], side),
      ) +
      importStudyHtml() +
      `<p id="archive-note" class="archive-note" role="status" aria-live="polite" hidden></p>`;
    bindStudyImport(grid);
    bindTip(grid.querySelector<HTMLElement>(".tips-card")!, "home");
    enableReorder();
  };
  enableReorder = bindStudyReorder(grid, studies, render);
  render();
  grid.addEventListener("click", (event) => {
    const side = (event.target as Element).closest<HTMLElement>("[data-show-archived]")?.dataset.showArchived;
    if (side !== "white" && side !== "black") return;
    showArchived[side] = !showArchived[side];
    try {
      localStorage.setItem(`${SHOW_ARCHIVED_KEY}-${side}`, showArchived[side] ? "1" : "0");
    } catch {
      // Remembered for this visit only.
    }
    render();
  });
  // Archiving says so for a few seconds, with Undo: a card that vanishes
  // could otherwise look deleted.
  let noteTimer: number | null = null;
  bindStudyArchive(grid, studies, render, (study) => {
    const note = document.getElementById("archive-note") as HTMLElement;
    note.innerHTML = `Archived “${escapeHtml(study.name)}”. <button class="archive-note__undo" type="button">Undo</button>`;
    note.hidden = false;
    (note.querySelector("button") as HTMLButtonElement).addEventListener("click", async () => {
      try {
        await setArchived(study, false);
        render();
      } catch (err) {
        window.alert(failure("Could not restore the study.", err));
      }
    });
    if (noteTimer !== null) window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => {
      const current = document.getElementById("archive-note");
      if (current) current.hidden = true;
    }, 8000);
  });
  bindStudyDelete(grid, studies, render);
  bindTitleScroll(grid);
  bindStudyDuplicate(grid, studies, render);
}

init();
