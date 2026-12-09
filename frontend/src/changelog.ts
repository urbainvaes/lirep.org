import { DAYS, kbd, type FigureName } from "./changelogEntries";
import { fetchMe, renderAuthArea } from "./layout";
import { pieceBadgeHtml, PIECES, TIERS, tierThreshold } from "./scoreTiers";

// The Changelog page: what changed, newest first, by day. Each change shows
// a one-line summary; clicking it opens the details, and for some changes a
// figure, drawn here. The entries themselves are in changelogEntries.ts.

// The tiers' thresholds for both sides, with the badges themselves: built
// from scoreTiers.ts, so the figure follows any change to the tiers.
function tiersFigure(): string {
  const rows = TIERS.map(
    (t) => `<tr>
      <td>${pieceBadgeHtml(t.tier, "sm")} ${t.label}</td>
      <td>${tierThreshold(t.white, "white")}%</td>
      <td>${tierThreshold(t.white, "black")}%</td>
    </tr>`,
  ).join("");
  return `<figure class="changelog-figure">
    <table class="changelog-tiers">
      <thead><tr><th>Tier</th><th>White</th><th>Black</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <figcaption>The tiers, from the expected score of the whole study. Black's thresholds are ${tierThreshold(TIERS[0].white, "white") - tierThreshold(TIERS[0].white, "black")} points lower, since Black scores less on average.</figcaption>
  </figure>`;
}

// The pieces by expected evaluation, each in a tier's colour: built from
// scoreTiers.ts, like the tiers' figure.
function piecesFigure(): string {
  const tiers = ["legendary", "brilliant", "gold", "silver", "bronze", "none"] as const;
  const rows = PIECES.map(
    (p, i) => `<tr>
      <td>${p.label}</td>
      <td>${i === PIECES.length - 1 ? `under +${PIECES[i - 1].from.toFixed(2)}` : `+${p.from.toFixed(2)} or more`}</td>
      <td>${tiers.map((t) => pieceBadgeHtml(t, "sm", p.piece)).join(" ")}</td>
    </tr>`,
  ).join("");
  return `<figure class="changelog-figure">
    <table class="changelog-tiers">
      <thead><tr><th>Piece</th><th>Expected evaluation</th><th>From Legendary to no tier</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <figcaption>The piece, from the expected evaluation in pawns for the studied side (shown from White's point of view: for Black, −1.00 or less is the king); its colour stays the expected score's tier.</figcaption>
  </figure>`;
}

function trophyFigure(): string {
  return `<figure class="changelog-figure">
    <div class="changelog-mock-card">
      <div class="changelog-mock-card__head">
        <div>
          <div class="changelog-mock-card__title">Najdorf, main lines</div>
          <div class="changelog-mock-card__meta">Black · 214 moves</div>
        </div>
        <span class="changelog-mock-card__trophy">${pieceBadgeHtml("gold", "sm")}</span>
      </div>
      <div class="changelog-mock-card__actions"><span>Open</span><span>Practice</span></div>
    </div>
    <figcaption>A study's card on the home page: the king at the top right, in the tier's colour, opens its Stats page.</figcaption>
  </figure>`;
}

function bulletFigure(): string {
  return `<figure class="changelog-figure">
    <div class="changelog-mock-bullet">
      <div class="changelog-mock-bullet__clock"><span>0:47</span><small>+2s a move</small></div>
      <div class="changelog-mock-bullet__options" role="presentation">
        <span class="is-on">Explorer frequencies</span><span>Uniform frequencies</span><span>Cycle</span>
      </div>
      <div class="changelog-mock-bullet__buttons"><span class="is-primary">Retry this line</span><span>Analysis</span></div>
    </div>
    <figcaption>One minute, plus two seconds a move, to play your whole line; the computer's replies follow the chosen frequencies.</figcaption>
  </figure>`;
}

function foldFigure(): string {
  return `<figure class="changelog-figure">
    <div class="changelog-mock-moves">
      <div><b>6.</b> Be3 e5</div>
      <div class="changelog-mock-moves__fold">▸ <b>7.</b> Nb3 Be6 <span class="changelog-mock-moves__stat">31% · 52.4%</span> <span class="changelog-mock-moves__count">(18)</span></div>
      <div class="changelog-mock-moves__fold">▸ <b>7.</b> Nf3 Be7 <span class="changelog-mock-moves__stat">12% · 54.1%</span> <span class="changelog-mock-moves__count">(7)</span></div>
      <div class="changelog-mock-moves__fold">▸ <b>7.</b> Nde2 Be7 <span class="changelog-mock-moves__stat">4% · 51.0%</span> <span class="changelog-mock-moves__count">(3)</span></div>
    </div>
    <figcaption>Closed folds in the move list: how often the reply is played, its expected score, and now, in parentheses, the number of moves inside.</figcaption>
  </figure>`;
}

function focusFigure(): string {
  return `<figure class="changelog-figure">
    <div class="changelog-mock-keys">
      <div>${kbd("Space")} or ${kbd("Z")}<span>focus mode on or off</span></div>
      <div>${kbd("Esc")}<span>leave focus mode</span></div>
      <div>${kbd("↑")} ${kbd("↓")}<span>previous / next variation</span></div>
      <div>${kbd("C")}<span>comment on the position</span></div>
    </div>
    <figcaption>The editor's new keys. Focus mode hides the site's header and gives the board the window's whole height.</figcaption>
  </figure>`;
}

const FIGURES: Record<FigureName, () => string> = {
  pieces: piecesFigure,
  trophy: trophyFigure,
  tiers: tiersFigure,
  bullet: bulletFigure,
  fold: foldFigure,
  focus: focusFigure,
};

function formatDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
}

function renderChangelog(root: HTMLElement): void {
  root.innerHTML = DAYS.map(
    (day) => `
      <section class="changelog-day">
        <h3 class="changelog-day__date"><time datetime="${day.date}">${formatDate(day.date)}</time></h3>
        <ul class="changelog-list">
          ${day.changes
            .map(
              (change) => `
            <li>
              <details class="changelog-item">
                <summary>
                  <span class="changelog-item__area">${change.area}</span>
                  <span class="changelog-item__summary">${change.summary}</span>
                  ${change.figure ? `<span class="changelog-item__has-figure" title="With a figure" aria-label="With a figure">▣</span>` : ""}
                </summary>
                <div class="changelog-item__body">
                  ${change.details}
                  ${change.figure ? FIGURES[change.figure]() : ""}
                </div>
              </details>
            </li>`,
            )
            .join("")}
        </ul>
      </section>`,
  ).join("");
}

async function init(): Promise<void> {
  const root = document.getElementById("changelog");
  if (root) renderChangelog(root);
  renderAuthArea(await fetchMe());
}

init();
