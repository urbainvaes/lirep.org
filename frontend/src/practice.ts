import { api, type PracticeSummary, checked, failure } from "./api";
import { statsLine, type BulletStats } from "./bulletStats";
import { escapeHtml, fetchMe, renderAuthArea, renderSignedOut } from "./layout";
import { bindTip, tipFooterHtml, tipMascotHtml } from "./tips";
import { activityTzOffset, renderPracticeOverview, type PracticeActivity } from "./practiceActivity";
import { openingMovesHtml, renderStudyGroups, splitStudyName, variationHtml, type StudyCardData } from "./studyCard";

const knowledgePct = (summary: PracticeSummary) => Math.round((summary.aggregateKnowledge ?? 0) * 100);

// The knowledge, top right where the home page has the badge, as a ring
// that fills up (as in the mobile app); its figure is in the row below.
function knowledgeRing(summary: PracticeSummary): string {
  if (summary.totalItems === 0) return "";
  const pct = knowledgePct(summary);
  return `<span class="study-card__header-end"><span class="knowledge-ring" style="--pct:${pct}" title="Knowledge score: ${pct}%" aria-hidden="true"></span></span>`;
}

// Under the title: the knowledge score, as a figure.
function knowledgeRowHtml(summary: PracticeSummary): string {
  return `
      <div class="study-card__score" title="How well you know this study's moves">
        <span>Knowledge score</span>
        <strong>${summary.totalItems === 0 ? "—" : `${knowledgePct(summary)}%`}</strong>
      </div>`;
}

// Under that: Bullet runs that reached the end of the
// preparation out of all runs (the last ones in the title).
function bulletRowHtml(bullet: BulletStats | undefined): string {
  const title = bullet?.runs
    ? `Bullet runs that reached the end of the preparation: ${statsLine(bullet)}`
    : "No Bullet runs yet: the Bullet button starts one";
  return `
      <div class="study-card__score" title="${title}">
        <span>Bullet score</span>
        <strong>${bullet?.runs ? `${bullet.successes} / ${bullet.runs}` : "—"}</strong>
      </div>`;
}

function renderCard(study: StudyCardData, summaries: Record<string, PracticeSummary>): string {
  const empty: PracticeSummary = { totalItems: 0, dueCount: 0, newCount: 0, aggregateKnowledge: null };
  const summary = summaries[String(study.id)] ?? empty;
  // Nothing due/new just means the schedule is satisfied for now — practice
  // is never gated by that, only by there being no moves to drill at all.
  const unavailableReason = summary.totalItems === 0 ? "This study has no moves of its own to practice yet." : "";

  const content = `
      <div class="study-card__header">
        <h3 title="${escapeHtml(study.name)}"><span class="study-card__title-text">${escapeHtml(splitStudyName(study.name).opening)}</span>${variationHtml(study.name)}</h3>
        ${knowledgeRing(summary)}
      </div>
      ${knowledgeRowHtml(summary)}
      ${bulletRowHtml(summary.bullet)}
      <div class="practice-card__counts">
        <span class="practice-badge practice-badge--due">${summary.dueCount} due</span>
        <span class="practice-badge practice-badge--new">${summary.newCount} new</span>
      </div>
      <div class="study-card__line">${openingMovesHtml(study)}</div>
  `;


  if (unavailableReason) {
    return `<article class="study-card study-card--summary practice-card practice-card--unavailable" aria-disabled="true" title="${unavailableReason}">${content}<p class="practice-card__status">${unavailableReason}</p></article>`;
  }

  // The whole card starts a practice session (the Practice link stretches
  // over it); Bullet sits above that link.
  return `
    <article class="study-card study-card--summary practice-card">
      ${content}
      <div class="practice-card__actions">
        <a class="practice-card__action practice-card__practice" href="/practice-session.html?id=${study.id}" title="Practice: raises your knowledge score" aria-label="Practice ${escapeHtml(study.name)}, to raise your knowledge score"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg></a>
        <a class="practice-card__action practice-card__bullet" href="/practice-session.html?id=${study.id}&amp;mode=bullet" title="Bullet: raises your Bullet score" aria-label="Bullet practice on ${escapeHtml(study.name)}, to raise your Bullet score"><span data-icon="&#xe032;" aria-hidden="true"></span></a>
      </div>
    </article>`;
}

// Shown with tips on (tips.ts): what this page's figures and buttons are.
function practiceTipsHtml(): string {
  const practiceIcon = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>`;
  return `
    <section class="tips tips-card" aria-label="Practice tips">
      ${tipMascotHtml("wink")}
      <h2 class="tips-card__title">Practising your studies</h2>
      <ul class="tips-card__list">
        <li><span class="tips-icon">${practiceIcon}</span> <strong>Practice</strong> (the button, or a click on the card): the board shows a position from your study and asks for your move; the opponent's replies play themselves. It asks first the positions that are due, then the new ones, in rounds of twenty.</li>
        <li><strong>Knowledge score</strong> (the ring, top right): how well you know the study's moves. A position counts fully once you've answered it right three times in a row, and less and less as time passes since you last did; a wrong answer starts it over, and positions never practised count 0.</li>
        <li><strong>due</strong>: positions you're starting to forget, worth practising again; <strong>new</strong>: positions you haven't practised yet. With nothing due or new, Practice still offers a review.</li>
        <li><span class="tips-icon" data-icon="&#xe032;"></span> <strong>Bullet</strong>: a timed run through the study against the computer, which by default plays the replies as often as they're played in the Explorer's games. You have a minute, plus two seconds per right move; a run succeeds if you reach the end of your prep in time. The <strong>Bullet score</strong> is your successful runs out of all of them.</li>
        <li>Above your studies: the moves you've practised each day over the last year, and your studies side by side.</li>
      </ul>
      ${tipFooterHtml()}
    </section>
  `;
}

async function init(): Promise<void> {
  const me = await fetchMe();
  renderAuthArea(me);

  const grid = document.getElementById("practice-grid");
  if (!grid) return;

  if (!me.authenticated) {
    renderSignedOut(grid);
    return;
  }

  let studies: StudyCardData[] = [];
  let summaries: Record<string, PracticeSummary> = {};
  let activity: PracticeActivity | null = null;
  // Why the studies couldn't be loaded, if they couldn't.
  let loadFailure = "";
  try {
    const [studiesRes, summaryRes, activityRes] = await Promise.all([
      api("/api/studies"),
      api("/api/practice/summary"),
      api(`/api/practice/activity?tzOffset=${activityTzOffset()}`),
    ]);
    // Archived studies are off the Practice page (see main.ts).
    checked(studiesRes);
    studies = ((await studiesRes.json()) as StudyCardData[]).filter((study) => !study.archived);
    if (summaryRes.ok) summaries = await summaryRes.json();
    if (activityRes.ok) activity = await activityRes.json();
  } catch (err) {
    loadFailure = failure("Could not load your studies.", err);
  }

  if (loadFailure) {
    grid.innerHTML = `<div class="empty-state" role="alert"><p>${escapeHtml(loadFailure)}</p></div>`;
    return;
  }
  if (studies.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <p>No studies yet. Create one first.</p>
        <a class="btn btn-primary" href="/study.html">New study</a>
      </div>
    `;
    return;
  }

  const knowledge = Object.fromEntries(
    Object.entries(summaries).map(([id, summary]) => [id, summary.totalItems ? summary.aggregateKnowledge : null]),
  );
  grid.innerHTML =
    practiceTipsHtml() +
    (activity ? renderPracticeOverview(activity, studies, knowledge) : "") +
    // In the home page's order (the account's, set by dragging there).
    renderStudyGroups(studies, (study) => renderCard(study, summaries), "practice-grid");
  bindTip(grid.querySelector<HTMLElement>(".tips-card")!, "practice");
  // On a narrow screen the calendar scrolls; start on the recent weeks.
  const scroll = grid.querySelector(".activity__scroll");
  if (scroll) scroll.scrollLeft = scroll.scrollWidth;
}

init();
