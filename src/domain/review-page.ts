import { publicRequirements } from './feedback.js';
import { ALLOWED_PATHS, parseAllowedPaths } from './allowed-paths.js';
import { MISSING_NOTES_ADVICE, MISSING_NOTES_WARNING, parseReviewNotes, reviewAdvice, reviewWarnings, REVIEW_NOTES, type ReviewWarning } from './scout.js';
import { SPEC_FILES } from './guide.js';
import { markUnsafe } from './visible-text.js';
import type { ExecutionBudget } from './budgets.js';

// A read-only page for one recorded revision of a drafted specification. This module has no I/O:
// the command reads the committed documents and writes the page.

/** The limits that apply to the run. Only a verified pilot record gives pilot limits. */
export type ReviewLimits =
  | { kind: 'pilot'; budget: ExecutionBudget; expiresAt: number }
  | { kind: 'policy'; budget: ExecutionBudget }
  | { kind: 'expired'; budget: ExecutionBudget; expiresAt: number }
  | { kind: 'unavailable'; reason: string };
export interface ReviewUsage { calls: number; activeMs: number }
export interface ReviewFacts {
  run: string; specCommit: string; digest: string;
  approvalMode: 'local' | 'github-comments';
  limits: ReviewLimits;
  /** Absent when the usage record cannot be read. */
  usage?: ReviewUsage;
  /** The names of committed files whose content the command did not keep. */
  otherFiles?: readonly string[];
  now: number;
}
export interface ReviewRequirement { id: string; name: string; statement: string }
export interface ReviewModel {
  run: string; specCommit: string; digest: string; approvalMode: 'local' | 'github-comments';
  title: string;
  /** The first section of the proposal, as Markdown. */
  outcome: { heading?: string; text: string };
  requirements: ReviewRequirement[];
  /** Set when the test writer cannot number the requirements. The run then stops after approval. */
  requirementsFault?: string;
  allowedPaths: string[];
  allowedPathsFault?: string;
  warnings: ReviewWarning[];
  advice?: string;
  limits: ReviewLimits;
  usage?: ReviewUsage;
  /** Committed files in the change folder that are not one of the six documents. */
  extraFiles: string[];
  missingFiles: string[];
}

const TITLE_CHARS = 200, STATEMENT_CHARS = 300;
const NOT_STATED = 'not stated';
const bounded = (text: string, limit: number) => text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
const lf = (text: string) => text.replace(/\r\n/g, '\n');
/** The first paragraph of a Markdown text: its first run of lines that are not blank and not a heading, joined. */
function firstParagraph(text: string): string {
  const out: string[] = [];
  for (const line of lf(text).split('\n')) {
    if (/^\s*$/.test(line) || /^#{1,6}\s/.test(line)) { if (out.length) break; continue; }
    out.push(line.trim());
  }
  return out.join(' ');
}

function proposalParts(text: string): { title: string; outcome: ReviewModel['outcome'] } {
  const lines = lf(text).split('\n');
  const title = lines.find(line => /^#\s+\S/.test(line))?.replace(/^#\s+/, '').replace(/^(proposal|change)\s*:\s*/i, '').trim() || NOT_STATED;
  const start = lines.findIndex(line => /^##\s+\S/.test(line));
  if (start >= 0) {
    const end = lines.findIndex((line, n) => n > start && /^#{1,2}\s/.test(line));
    const body = lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
    return { title: bounded(title, TITLE_CHARS), outcome: { heading: lines[start]!.replace(/^##\s+/, '').trim(), text: body || NOT_STATED } };
  }
  return { title: bounded(title, TITLE_CHARS), outcome: { text: firstParagraph(lines.filter(line => !/^#\s/.test(line)).join('\n')) || NOT_STATED } };
}

function firstSentence(body: string): string {
  const paragraph = firstParagraph(body);
  return bounded(/^(.+?[.!?])(?:\s|$)/.exec(paragraph)?.[1] ?? paragraph, STATEMENT_CHARS);
}

/** The requirements as the test writer numbers them, each with the first sentence of its body. */
function requirementList(contract: string | undefined): Pick<ReviewModel, 'requirements' | 'requirementsFault'> {
  const fault = (reason: string) => ({ requirements: [], requirementsFault: `The test writer cannot use this contract: ${reason}. If you approve it, the run stops at the next stage.` });
  if (contract === undefined) return fault('the draft has no specs/contract/spec.md');
  let names: Record<string, string>;
  try { names = publicRequirements(contract); }
  catch (error) { return fault((error as Error).message); }
  // The same expression as publicRequirements, so each body belongs to the heading with the same number.
  const headings = [...contract.matchAll(/^### Requirement:\s*(.+)$/gm)];
  const bodies = headings.map(match => {
    const rest = contract.slice(match.index + match[0].length);
    const next = /^#{1,6}\s/m.exec(rest);
    return rest.slice(0, next ? next.index : undefined);
  });
  return { requirements: Object.entries(names).map(([id, name], n) => ({ id, name, statement: firstSentence(bodies[n] ?? '') || 'no statement' })) };
}

function allowedPathList(text: string | undefined): Pick<ReviewModel, 'allowedPaths' | 'allowedPathsFault'> {
  const fault = (reason: string) => ({ allowedPaths: [], allowedPathsFault: `${ALLOWED_PATHS} is missing or not valid: ${reason}. The approval refuses this specification.` });
  if (text === undefined) return fault('the draft has no such file');
  try { return { allowedPaths: parseAllowedPaths(lf(text)) }; }
  catch (error) { return fault((error as Error).message); }
}

/** The summary of one recorded revision. The documents are the committed files of the change folder, by relative path. */
export function reviewModel(documents: Readonly<Record<string, string>>, facts: ReviewFacts): ReviewModel {
  const known: readonly string[] = SPEC_FILES;
  const notes = documents[REVIEW_NOTES];
  // Without notes the warnings are unknown. The page and the guide must not report a draft without warnings.
  const review = notes === undefined ? undefined : parseReviewNotes(notes);
  const warnings = review ? reviewWarnings(review) : [MISSING_NOTES_WARNING];
  const advice = review ? reviewAdvice(review) : MISSING_NOTES_ADVICE;
  return {
    run: facts.run, specCommit: facts.specCommit, digest: facts.digest, approvalMode: facts.approvalMode,
    ...proposalParts(documents['proposal.md'] ?? ''),
    ...requirementList(documents['specs/contract/spec.md']),
    ...allowedPathList(documents[ALLOWED_PATHS]),
    warnings, ...(advice ? { advice } : {}),
    limits: facts.limits, ...(facts.usage ? { usage: facts.usage } : {}),
    extraFiles: [...new Set([...Object.keys(documents), ...(facts.otherFiles ?? [])])].filter(path => !known.includes(path)).sort(),
    missingFiles: known.filter(path => !Object.hasOwn(documents, path)),
  };
}

const utc = (time: number) => `${new Date(time).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const minutes = (ms: number) => Math.floor(ms / 60_000);

/** The usage and limit lines, as plain text. The page and the guide show the same facts. */
export function limitLines(model: Pick<ReviewModel, 'limits' | 'usage'>, now: number): string[] {
  const { limits, usage } = model;
  // The usage shows for every kind of limit. An unreadable usage record shows as unknown.
  const calls = usage ? String(usage.calls) : 'unknown', active = usage ? String(minutes(usage.activeMs)) : 'unknown';
  if (limits.kind === 'unavailable') return [`Limits and expiry: unavailable. ${limits.reason}`, `Model calls used: ${calls}.`, `Active time used: ${active} minutes.`];
  const { budget } = limits;
  return [
    limits.kind === 'policy' ? 'Source: the policy limits. This run has no pilot authorisation.' : 'Source: the pilot authorisation of this run.',
    `Model calls: ${calls} of ${budget.maxModelCalls} used.`,
    `Active time: ${active} of ${minutes(budget.activeTimeoutMs)} minutes used.`,
    `Code repairs allowed: ${budget.maxRepairs}. Human revisions allowed: ${budget.maxRevisions}.`,
    ...(limits.kind === 'pilot' ? [`The authorisation ends at ${utc(limits.expiresAt)}, in ${Math.max(0, minutes(limits.expiresAt - now))} minutes. You cannot extend it. After that time you can only cancel this run.`] : []),
    ...(limits.kind === 'expired' ? [`The pilot authorisation expired at ${utc(limits.expiresAt)}. You can only cancel this run.`] : []),
  ];
}

/** One line that states what will be built: the proposal title, or the first sentence of its outcome when the title says nothing. */
export function buildLine(model: Pick<ReviewModel, 'title' | 'outcome'>): string {
  if (!/^(not stated|proposal|change|summary|why)$/i.test(model.title.trim())) return model.title;
  return model.outcome.text === NOT_STATED ? NOT_STATED : firstSentence(model.outcome.text) || NOT_STATED;
}

/** What happens after approval. The approval instruction follows the frozen approval mode. */
export function nextStages(model: Pick<ReviewModel, 'approvalMode' | 'run' | 'specCommit'> & Partial<Pick<ReviewModel, 'limits'>>): string[] {
  // An expired pilot cannot be replaced, so the stages below do not apply to this run.
  if (model.limits?.kind === 'expired') return ['The pilot authorisation of this run expired, so this run cannot continue. Cancel it. A new run needs a new request preparation and a new pilot authorisation.'];
  return [
    model.approvalMode === 'local'
      // The commit binds the approval to this page: a later revision is refused before the prompt.
      ? `Approve in the terminal: choose Approve in the guide, or run aegean approve --run ${model.run} --expect-commit ${model.specCommit}. Aegean shows the request and the exact change, and you type the confirmation yourself.`
      : 'This project approves the specification by a comment on its pull request, not in the guide. The description of the draft pull request gives the exact comment. This page names no command for this mode.',
    'Continue the run. The test writer turns the requirements into hidden test cases. It does not see the code.',
    'Aegean runs the hidden cases on the base revision. The build runs only if the base fails at least one protected case.',
    'The Builder changes only the files in the list above. The verifier runs the project checks and the hidden cases, and a reviewer checks the change.',
    'Publication needs your separate approval. Aegean never merges; you merge the pull request yourself.',
  ];
}

// HTML. Every text is marked and escaped before any tag is added; no tag or attribute comes from a document.

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Marks unsafe characters, then escapes the text for an HTML element or attribute. */
export const escapeHtml = (text: string): string => markUnsafe(text).replace(/[&<>"']/g, character => ENTITIES[character]!);

/** Inline Markdown: code spans and bold. A link stays as its text, with its target in the text. */
function inline(text: string): string {
  return text.split(/(`[^`\n]+`)/).map(part => part.length > 2 && part.startsWith('`') && part.endsWith('`')
    ? `<code>${escapeHtml(part.slice(1, -1))}</code>`
    : escapeHtml(part).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')).join('');
}

const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
// A separator row is complete: each cell holds only dashes and colons. Any other row stays visible as text.
// Each cell is checked alone, so the time is linear in the length of the row.
const separator = (line: string | undefined) => line !== undefined && line.includes('-') && cells(line).every(cell => /^:?-{3,}:?$/.test(cell));
const tableStart = (lines: string[], i: number) => lines[i]!.trimStart().startsWith('|') && separator(lines[i + 1]);
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/**
 * A Markdown subset for drafts: headings, paragraphs, lists, pipe tables, fenced code, inline code and bold.
 * Document headings start at level 3, below the headings of the page.
 */
export function renderMarkdown(text: string): string {
  // Unsafe characters become markers first, so a line separator cannot split a line for one rule and not another.
  const lines = markUnsafe(lf(text)).split('\n'), out: string[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = []; i++;
      // A closing fence has the same character, at least the same length and nothing after it. An unclosed fence runs to the end.
      const close = new RegExp(`^\\s{0,3}${fence[1]![0] === '`' ? '`' : '~'}{${fence[1]!.length},}\\s*$`);
      while (i < lines.length && !close.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      out.push(`<pre><code>${escapeHtml(body.join('\n'))}</code></pre>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { const level = Math.min(6, heading[1]!.length + 2); out.push(`<h${level}>${inline(heading[2]!.trim())}</h${level}>`); i++; continue; }
    if (tableStart(lines, i)) {
      const head = cells(line); i += 2; const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trimStart().startsWith('|')) rows.push(cells(lines[i++]!));
      out.push(`<table><thead><tr>${head.map(cell => `<th>${inline(cell)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${inline(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const ordered = /^\s*\d/.test(line), items: string[] = [], start = i;
      // A list ends at a blank line or at the start of another block, for example a fenced example.
      while (i < lines.length && lines[i]!.trim() && (i === start || !(FENCE.test(lines[i]!) || /^#{1,6}\s/.test(lines[i]!) || tableStart(lines, i)))) {
        const item = LIST_ITEM.exec(lines[i]!);
        if (item) items.push(`<li${item[1]!.length >= 2 ? ' class="nested"' : ''}>${inline(item[3]!)}`);
        else if (items.length) items[items.length - 1] += ` ${inline(lines[i]!.trim())}`;
        i++;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(item => `${item}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^#{1,6}\s/.test(lines[i]!) && !FENCE.test(lines[i]!) && !LIST_ITEM.test(lines[i]!) && !tableStart(lines, i)) paragraph.push(lines[i++]!.trim());
    // Each pass consumes at least one line: a line that no rule takes becomes a paragraph.
    if (!paragraph.length) paragraph.push(lines[i++]!.trim());
    out.push(`<p>${inline(paragraph.join(' '))}</p>`);
  }
  return out.join('\n');
}

/** The Content-Security-Policy of the page: no script, no external resource, no form, inline style only. */
export const REVIEW_PAGE_POLICY = "default-src 'none'; style-src 'unsafe-inline'";

const STYLE = `
:root { color-scheme: light dark; --warn: #b26b00; --fault: #b00020; --muted: #666; --rule: #ccc; }
body { font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 52rem; margin: 2rem auto; padding: 0 1rem; overflow-wrap: anywhere; }
header { color: var(--muted); font-size: 0.9rem; border-bottom: 1px solid var(--rule); padding-bottom: 0.5rem; }
h1 { font-size: 1.7rem; margin-bottom: 0.25rem; }
h2 { font-size: 1.25rem; margin-top: 2rem; border-bottom: 1px solid var(--rule); }
section.warn { border-left: 4px solid var(--warn); padding-left: 1rem; }
.fault { border: 2px solid var(--fault); padding: 0.5rem 1rem; font-weight: 600; }
.req { margin: 0.4rem 0; } .req b { font-family: ui-monospace, Menlo, monospace; margin-right: 0.5rem; }
.statement { color: var(--muted); display: block; }
pre { white-space: pre-wrap; background: rgba(127,127,127,0.12); padding: 0.75rem; }
code { font-family: ui-monospace, Menlo, monospace; font-size: 0.9em; }
table { border-collapse: collapse; } th, td { border: 1px solid var(--rule); padding: 0.25rem 0.5rem; vertical-align: top; }
li.nested { margin-left: 1.5rem; }
details { margin: 0.75rem 0; } summary { cursor: pointer; font-weight: 600; }
`;

/** One static HTML page for the review. It has no script and loads nothing. */
export function reviewPage(model: ReviewModel, documents: Readonly<Record<string, string>>, now: number): string {
  const h = escapeHtml, list = (items: string[]) => `<ul>${items.map(item => `<li>${h(item)}</li>`).join('')}</ul>`;
  const folded = (path: string, label: string) => documents[path] === undefined ? '' : `<details><summary>${h(label)} (${h(path)})</summary>${renderMarkdown(documents[path]!)}</details>`;
  const faults = [model.requirementsFault, model.allowedPathsFault].filter((fault): fault is string => Boolean(fault));
  const checks = model.warnings.length
    ? `<section class="warn"><h2>Check before you approve</h2><p>${h(model.advice ?? '')}</p>${model.warnings.map(group => `<h3>${h(group.heading)}</h3>${list(group.items)}`).join('')}</section>`
    : '<section><h2>Check before you approve</h2><p>The Scout reports no open questions and no uncovered request needs.</p></section>';
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${REVIEW_PAGE_POLICY}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Review: ${h(model.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>Read-only review of a drafted specification. This page changes nothing. Run ${h(model.run)}, revision ${h(model.specCommit.slice(0, 12))}, specification digest ${h(model.digest)}.</header>
<main>
<h1>${h(model.title)}</h1>
${faults.map(fault => `<p class="fault">${h(fault)}</p>`).join('\n')}
<section><h2>What will be built</h2>${model.outcome.heading ? `<h3>${h(model.outcome.heading)}</h3>` : ''}${renderMarkdown(model.outcome.text)}</section>
<section><h2>Requirements (${model.requirements.length})</h2>${model.requirementsFault ? `<p class="fault">${h(model.requirementsFault)}</p>` : `<p>The test writer numbers the requirements in this order.</p>${model.requirements.map(item => `<p class="req"><b>${h(item.id)}</b>${h(item.name)}<span class="statement">${inline(item.statement)}</span></p>`).join('')}`}</section>
<section><h2>Files the Builder may change</h2>${model.allowedPathsFault ? `<p class="fault">${h(model.allowedPathsFault)}</p>` : `<p>A path that ends with / allows each file below it. Aegean refuses a change to any other path.</p><ul>${model.allowedPaths.map(path => `<li><code>${h(path)}</code></li>`).join('')}</ul>`}</section>
${checks}
<section><h2>Usage, limits and expiry</h2>${list(limitLines(model, now))}</section>
<section><h2>What happens after approval</h2><ol>${nextStages(model).map(step => `<li>${h(step)}</li>`).join('')}</ol></section>
<section><h2>Details</h2>
${folded('proposal.md', 'Full proposal')}
${folded('specs/contract/spec.md', 'Full contract with scenarios')}
${folded('design.md', 'Design')}
${folded('tasks.md', 'Tasks')}
${folded(REVIEW_NOTES, 'Scout review notes')}
${model.extraFiles.length ? `<p>Other committed files in the change folder:</p>${list(model.extraFiles)}` : ''}
${model.missingFiles.length ? `<p>Documents that this draft does not have:</p>${list(model.missingFiles)}` : ''}
</section>
</main>
</body>
</html>
`;
}
