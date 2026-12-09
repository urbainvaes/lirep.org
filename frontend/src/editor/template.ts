// The study editor's page, as HTML: the title line, the board and its
// buttons, the move list's card, the tools' card (see ../study.ts, which
// fills it in and makes it work).

import { boardColumnHtml, toolTabsHtml } from "../analysisTools";
import { EVAL_DEPTHS } from "../evalCache";
import {
  LEAF_VALUE_DESCRIPTIONS,
  LEAF_VALUE_LABELS,
  LEAF_VALUE_SHORT_LABELS,
  explorerSettingsFormHtml,
  type ExplorerSettings,
  type ExplorerSpeed,
  type LeafValue,
} from "../explorer";
import { FOCUS_SHORTCUT_HTML } from "../focusMode";
import { escapeHtml } from "../layout";
import { MOVE_LEVELS } from "../suggest";
import { FOLD_SWITCHES_HTML } from "../tree";

export const sideLabel = (side: "white" | "black") => (side === "white" ? "Playing White" : "Playing Black");

export interface EditorHtmlOptions {
  /** The study edited; null for a new one, whose side is still to choose. */
  existing: { id: number; name: string; side: "white" | "black"; shared?: boolean } | null;
  newStudySide: "white" | "black";
  settings: ExplorerSettings;
  ratingBuckets: number[];
  allSpeeds: ExplorerSpeed[];
  /** Whether the server has the Lirep Explorer (the 2016 sample). */
  lirepAvailable: boolean;
}

export function editorHtml(o: EditorHtmlOptions): string {
  const { existing, newStudySide, settings, ratingBuckets, allSpeeds, lirepAvailable } = o;
  return `
    <div class="study-editor study-editor--edit">
      <header class="study-head">
        <div class="study-head__title">
          ${
            existing
              ? `<span class="side-pawn side-pawn--${existing.side} study-head__side" title="${existing.side === "white" ? "Playing White" : "Playing Black"}" aria-label="${existing.side === "white" ? "Playing White" : "Playing Black"}">${existing.side === "white" ? "♙" : "♟"}</span>`
              : `<select id="study-color" class="study-color-select" aria-label="Side" title="Which side is this repertoire for? This can't be changed after saving.">
                    <option value="white" ${newStudySide === "white" ? "selected" : ""}>Playing White</option>
                    <option value="black" ${newStudySide === "black" ? "selected" : ""}>Playing Black</option>
                  </select>`
          }
          <h1 id="study-title" class="study-title" title="Rename" ${existing ? "" : "hidden"}>${existing ? escapeHtml(existing.name) : ""}</h1>
          <button id="rename-btn" class="study-rename-btn" type="button" aria-label="Rename study" title="Rename" ${existing ? "" : "hidden"}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <input
            id="study-name"
            class="study-name-input"
            type="text"
            placeholder="Name this study"
            aria-label="Study name"
            value="${existing ? escapeHtml(existing.name) : ""}"
            ${existing ? "hidden" : ""}
          />
        </div>
        <div class="study-head__links" id="study-links" ${existing ? "" : "hidden"}>
          <a class="study-head__link" id="study-stats-link" href="/stat.html?id=${existing?.id ?? ""}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/></svg>Stats</a>
          <a class="study-head__link" id="study-practice-link" href="/practice-session.html?id=${existing?.id ?? ""}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>Practice</a>
          <a class="study-head__link" id="study-games-link" href="/games.html?id=${existing?.id ?? ""}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>Games</a>
          <details class="study-menu" id="study-menu">
            <summary class="btn btn-secondary" aria-label="More study options">⋯</summary>
            <div class="study-menu__panel">
              <label class="study-share">
                <input type="checkbox" id="study-shared" ${existing?.shared ? "checked" : ""} />
                Share with the community
              </label>
              <p class="study-menu__note">Shared studies appear on the Community page, and other people can import a copy.</p>
              <button id="export-study-btn" class="btn btn-secondary" type="button" title="Download this study as a Lirep study file, to import later">Export to file</button>
              <button id="delete-study-btn" class="btn btn-danger" type="button">Delete study</button>
            </div>
          </details>
        </div>
      </header>

      <section id="editor-tips" class="tips editor-tips" aria-label="Study editor tips"></section>

      <div class="study-grid">
        ${boardColumnHtml({ focus: true, lines: true })}

        <div class="study-side-col">
          <div class="study-side-col__inner">
            <div class="study-card study-card--moves">
              <div class="study-actions">
                ${FOLD_SWITCHES_HTML}
                <button id="comment-btn" class="btn btn-secondary study-icon-btn" type="button" aria-expanded="false" aria-controls="comment-editor" aria-label="Comment on this position" title="Comment on this position"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></button>
                <a id="open-lichess-analysis" class="btn btn-secondary study-icon-btn" data-icon="&#xe05f;" aria-label="Open position in Lichess analysis" title="Open position in Lichess analysis" href="https://lichess.org/analysis" target="_blank" rel="noopener noreferrer"></a>
                <button id="start-point-btn" class="btn btn-secondary study-icon-btn study-start-btn" type="button" aria-label="Set as starting point" title="Set as starting point"><span aria-hidden="true">🏁</span><span class="study-start-btn__cross" aria-hidden="true">✕</span></button>
                <a id="practice-from-here" class="btn btn-secondary study-icon-btn" aria-label="Practice from here" title="Practice from here: only the variation after this move"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg></a>
                <a id="bullet-from-here" class="btn btn-secondary study-icon-btn" data-icon="&#xe032;" aria-label="Bullet from here" title="Bullet from here: only the variation after this move (not counted in the Bullet score)"></a>
                <button id="delete-btn" class="btn btn-secondary study-icon-btn" type="button" data-icon="&#xe04f;" aria-label="Delete this move" title="Delete this move and everything after it (Delete)"></button>
                <span id="focus-save-status" class="focus-save-status" role="status" aria-live="polite"></span>
                <button id="keyboard-help-btn" class="btn btn-secondary study-keyboard-help-btn" type="button" aria-label="Show keyboard shortcuts" aria-expanded="false" aria-controls="keyboard-help">?</button>
              </div>
              <div id="off-prep-bar" class="study-actions off-prep-bar" hidden>
                <span class="off-prep-bar__label">Out of prep</span>
                <button id="replace-prep-btn" class="btn btn-secondary btn-small" type="button" title="Put this line in the study in place of the move you had here">Replace prep</button>
                <button id="back-to-prep-btn" class="btn btn-primary btn-small" type="button" title="Back to where the line left the prep (Esc)">Back to prep</button>
              </div>
              <div id="keyboard-help" class="study-keyboard-help" role="region" aria-label="Keyboard shortcuts" tabindex="-1" hidden>
                <p class="study-keyboard-help__title">Keyboard shortcuts</p>
                <p class="study-keyboard-help__intro">Click a move to jump there. Play a different move from any point to start a variation; a different move of yours where you have one leaves the prep, without changing the study.</p>
                <ul>
                  <li><kbd>←</kbd> / <kbd>→</kbd> Previous / next move</li>
                  <li><kbd>↑</kbd> / <kbd>↓</kbd> Previous / next variation</li>
                  <li><kbd>Shift</kbd>+<kbd>↑</kbd> / <kbd>↓</kbd> Start / end of line</li>
                  <li><kbd>Delete</kbd> Delete selected move and its branches</li>
                  <li><kbd>Esc</kbd> Back to prep</li>
                  <li><kbd>C</kbd> Comment on this position</li>
                  <li><kbd>F</kbd> Flip the board</li>
                  ${FOCUS_SHORTCUT_HTML}
                  <li><kbd>?</kbd> Show / hide these shortcuts</li>
                </ul>
              </div>
              <p id="live-score" class="live-score" aria-live="polite" hidden></p>
              <div id="tree-view" class="tree-view"></div>
              <div class="study-comment-editor" id="comment-editor" hidden>
                <textarea id="study-comment" rows="2" placeholder="Comment on this position" aria-label="Comment on selected position"></textarea>
              </div>
              <div class="study-moves-footer">
                <span class="study-moves-footer__info">
                  <span id="study-side-label" ${existing ? "" : "hidden"}>${existing ? sideLabel(existing.side) : ""}</span>
                  <button id="study-start-badge" class="study-moves-footer__start" type="button" title="Go to the starting point" hidden></button>
                </span>
                <span id="study-save-status" class="study-save-status" role="status" aria-live="polite">${existing ? "Saved" : "Name this study to start auto-saving."}</span>
              </div>
            </div>

            <div class="study-card study-card--tools">
              <div id="tool-explorer" class="tool-panel tool-panel--explorer">
                <div id="explorer-panel" class="explorer-panel"></div>
              </div>

              <div id="tool-settings" class="tool-panel tool-panel--settings" hidden>
                <div class="tool-settings__group">
                  <h3 class="tool-settings__title">Opening Explorer</h3>
                  <p class="tool-settings__note">Which games the Explorer shows. They are also the ones this study's stats are calculated with.</p>
                  <div id="explorer-settings-form">${explorerSettingsFormHtml(settings, {
                    lirepAvailable,
                    ratingBuckets,
                    speeds: allSpeeds,
                  })}</div>
                </div>
                <div class="tool-settings__group">
                  <h3 class="tool-settings__title">End of preparation</h3>
                  <p class="tool-settings__note">How the expected score values a line where your preparation ends, in the move list's figures and on the Stats page. <a class="tool-settings__doc" href="/doc/expected-score.html#leaf-values" target="_blank" rel="noopener">How each works</a></p>
                  <div class="tool-settings__radios" id="leaf-value-radios" role="radiogroup" aria-label="Value at the end of preparation">
                    ${(Object.keys(LEAF_VALUE_LABELS) as LeafValue[])
                      .map(
                        (leaf) => `<label class="tool-settings__radio" title="${LEAF_VALUE_DESCRIPTIONS[leaf]}"><input type="radio" name="leaf-value" value="${leaf}"${(settings.leafValue ?? "explorer") === leaf ? " checked" : ""} />${LEAF_VALUE_SHORT_LABELS[leaf]}</label>`,
                      )
                      .join("")}
                  </div>
                </div>
                <div class="tool-settings__group" id="figures-depth-group">
                  <h3 class="tool-settings__title">Stockfish depth</h3>
                  <p class="tool-settings__note">How deep Stockfish evaluates the lines' ends it values: saved with the study, for its figures, its suggested moves and its Stats page. Evaluations already made in this browser at that depth are reused; Calculate makes the others.</p>
                  <div class="tool-settings__radios" id="figures-depth" role="radiogroup" aria-label="Stockfish depth">
                    ${EVAL_DEPTHS.map((d) => `<label class="tool-settings__radio"><input type="radio" name="figures-depth" value="${d}" />${d} · ${({ 8: "Quick", 12: "Balanced" } as Record<number, string>)[d] ?? "Thorough"}</label>`).join("")}
                  </div>
                </div>
              </div>

              <div id="tool-suggest" class="tool-panel tool-panel--settings" hidden>
                <div class="tool-settings__group">
                  <h3 class="tool-settings__title">Suggest moves <span class="suggest-doc">(see <a href="/doc/suggested-moves.html" target="_blank" rel="noopener" title="How the moves are chosen: the algorithm, in the documentation">how it works</a>)</span></h3>
                  <p class="tool-settings__note">Adds your moves one at a time, each the one raising the expected score most, with the end-of-prep value set in the settings (<span id="suggest-valued"></span>). Nothing goes into the study until you add it. Fast, but not always the best: a move worth little alone, but much with the next one, is missed.</p>
                  <div class="suggest-goal" role="radiogroup" aria-label="How many moves">
                    <label class="tool-settings__radio"><input type="radio" name="suggest-goal" value="moves" checked />Add<input id="suggest-moves" type="number" min="1" max="200" value="5" aria-label="Number of moves" />moves</label>
                    <label class="tool-settings__radio"><input type="radio" name="suggest-goal" value="target" />Until the expected score reaches<input id="suggest-target" type="number" min="1" max="100" step="0.5" value="55" aria-label="Target expected score, in percent" />%</label>
                  </div>
                  <div class="suggest-goal" role="radiogroup" aria-label="Where">
                    <label class="tool-settings__radio"><input type="radio" name="suggest-scope" value="study" checked />In the whole study (from its starting point)</label>
                    <label class="tool-settings__radio"><input type="radio" name="suggest-scope" value="here" />After the selected move only</label>
                  </div>
                  <details class="suggest-advanced">
                    <summary>Advanced</summary>
                    <label>Your most played moves considered in a position<input id="suggest-candidates" type="number" min="1" max="10" value="6" /></label>
                    <label>Games a move needs to be considered<input id="suggest-min-games" type="number" min="1" value="100" /></label>
                    <label>Replies left out below this share of games (%)<input id="suggest-min-reach" type="number" min="0" max="100" step="0.1" value="0.2" /></label>
                    <label title="By the centipawns a move loses against Stockfish's best: its evaluation before the move minus after it. Stockfish then evaluates the moves tried, at the depth in the settings">Moves allowed
                      <select id="suggest-level">
                        <option value="" selected>Any</option>
                        ${MOVE_LEVELS.map((level) => `<option value="${level.cp}">${level.label} (losing at most ${level.cp} cp)</option>`).join("")}
                        <option value="custom">Losing at most…</option>
                      </select>
                      <span id="suggest-max-loss-field" hidden><input id="suggest-max-loss" type="number" min="0" step="5" value="50" aria-label="Most centipawns lost" />cp</span>
                    </label>
                  </details>
                  <div class="suggest-actions">
                    <button id="suggest-one-btn" class="btn btn-secondary btn-small" type="button">Suggest one move</button>
                    <button id="suggest-run-btn" class="btn btn-primary btn-small" type="button">Run</button>
                    <button id="suggest-stop-btn" class="btn btn-secondary btn-small" type="button" hidden>Stop</button>
                    <button id="suggest-add-all-btn" class="btn btn-secondary btn-small" type="button" hidden>Add all</button>
                    <button id="suggest-clear-btn" class="btn btn-secondary btn-small" type="button" hidden>Clear</button>
                  </div>
                  <p id="suggest-status" class="suggest-status" aria-live="polite"></p>
                  <ol id="suggest-list" class="suggest-list"></ol>
                </div>
              </div>

              ${toolTabsHtml({ suggest: true, settings: true })}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}
