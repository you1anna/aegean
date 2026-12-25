import { basename, join, resolve } from 'node:path';
import { lstat, readdir, writeFile } from 'node:fs/promises';
import { ZodError } from 'zod';
import { readBoundedEvidenceFile } from '../adapters/acceptance-evidence.js';
import { atomicJson, privateDirectory, readBoundedFile } from '../adapters/files.js';
import { clean, expandHome } from '../adapters/terminal.js';
import { PilotLimitsSchema, parsePilotLimits } from '../domain/pilot-limits.js';
import { GuideStop, ENDED, SPEC_FILES, REQUEST_TEMPLATE, SAVED_REQUEST_CHOICES, LIMIT_FIELDS, requestTitle, checkFix, checkLevel, limitFault, runChoices, moreChoices, type Choice, type GuideUi, type RunAction, type RunFacts } from '../domain/guide.js';
import type { ReviewSummary } from '../domain/scout.js';
import { buildLine, type ReviewModel } from '../domain/review-page.js';
import { markUnsafe } from '../domain/visible-text.js';
import type { ReviewPageResult } from './review-page.js';
import { REQUEST_MAX_BYTES, type State } from '../domain/run.js';
import { recoveryHint } from './cli-arguments.js';
import { describeIdea } from './guide-idea.js';
import { ProjectPreviewChanged } from './definition.js';
import { digest } from '../domain/digest.js';
import { decodeRequest } from './prepare.js';
import { DEFINITION_LIMITS, displaySafe } from '../domain/definition.js';
import type { Readiness } from './runtime.js';

export interface Guide {
  ui: GuideUi;
  /** The command-line dispatch. The guide has no other route to an effect, so each gate stays in its command. */
  execute(args: string[]): Promise<unknown>;
  /** Opens the operator's editor. False means that no editor is set. */
  edit(path: string): Promise<boolean>;
  state: string;
  signal: AbortSignal;
  now(): number;
}
export interface GuideOutcome { run?: string; interrupted: boolean }

interface Listing { runs: { id: string; host: string; state: string }[] }
interface ProjectCheck { base: string; project: { repository: string }; agentContext: { digest: string; files: { path: string; bytes: number; required: boolean }[]; omitted: string[]; bytes: number; limitBytes: number } }
interface Prepared { id: string; reused: boolean }
interface Resumed { blocked?: string; action?: string; pr?: number }
interface RunStatus { state: State; blocked?: string; pilotState?: string; reason?: string; error?: string; spec?: string; specCommit?: string; pilot?: { expiresAt: string }; specification?: string; review?: ReviewSummary; next?: string[] }
/** The verified summary that the operator saw, and the recorded commit that it describes. Approve names this commit. */
interface Reviewed { specCommit: string; summary: ReviewModel }
type Mode = { label: string; echo?: boolean } | 'terminal';

const stop = { value: 'stop', label: 'Stop here' } as const;
const again = { value: 'again', label: 'Try again' } as const;
/** The file list choice that gives paths. No specification file has this name. */
const SHOW_PATHS = 'paths';
/** An edit outside the guide changes the specification head. The approval refuses that head until the edit is recorded. */
const RECORD_EDITS = 'After you save the files, select "Record my edits to the specification".';
const shown = (args: string[]) => `aegean ${args.map(arg => /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`).join(' ')}`;

/** Runs one installed command. A failure is shown with its recovery hint; the caller offers the next choice. */
async function command<T>(g: Guide, args: string[], mode: Mode): Promise<T | undefined> {
  if (g.signal.aborted) throw new GuideStop(true);
  if (mode === 'terminal' || mode.echo !== false) g.ui.note(`$ ${shown(args)}`);
  try {
    const result = mode === 'terminal' ? await g.execute(args) : await g.ui.task(mode.label, () => g.execute(args));
    if (g.signal.aborted) throw new GuideStop(true);
    return result as T;
  }
  catch (error) {
    if (error instanceof GuideStop) throw error;
    if (g.signal.aborted) throw new GuideStop(true);
    if (error instanceof ProjectPreviewChanged) throw error;
    const message = error instanceof Error ? error.message : String(error);
    g.ui.bad(message); g.ui.note(recoveryHint(args[0], message));
    return undefined;
  }
}
async function retry(g: Guide): Promise<void> {
  if (await g.ui.select('What do you want to do?', [again, stop]) === 'stop') throw new GuideStop();
}

async function host(g: Guide): Promise<Readiness> {
  g.ui.step('Host');
  for (;;) {
    const report = await command<Readiness>(g, ['doctor'], { label: 'Check the host' });
    if (!report) { await retry(g); continue; }
    for (const check of report.checks) {
      const level = checkLevel(check);
      if (level === 'pass') g.ui.good(`${check.name}: ${check.detail}`);
      else if (level === 'info') g.ui.note(`  ${check.name}: this release is not accepted. A pilot authorisation covers one run.`);
      else g.ui.bad(`${check.name}: ${check.detail}`);
    }
    if (report.prerequisitesReady) return report;
    const failed = report.checks.filter(check => checkLevel(check) === 'fail');
    const fixes = failed.flatMap(check => checkFix(check.name) ?? []);
    g.ui.warn(`${failed.length} host ${failed.length === 1 ? 'check' : 'checks'} failed. A pilot authorisation and a model call need each check to pass.`);
    g.ui.note(`The operations guide gives the procedure for each check: ${report.operations}`);
    const configured = report.checks.some(check => check.name === 'host-config' && check.ok);
    const choice = await g.ui.select<string>('What do you want to do?', [
      ...fixes.map((fix, n) => ({ value: `fix-${n}`, label: fix.label, hint: shown(fix.command) })),
      { value: 'again', label: 'Check the host again' },
      ...(configured ? [{ value: 'continue', label: 'Continue without these checks', hint: 'a later step can fail' }] : []),
      stop,
    ]);
    if (choice === 'stop') throw new GuideStop();
    if (choice === 'continue') return report;
    const fix = fixes[Number(choice.slice(4))];
    if (fix) await command(g, fix.command, fix.terminal ? 'terminal' : { label: fix.label });
  }
}

/** Returns an unfinished run of this host that the operator selects, or nothing for a new request. */
async function chooseRun(g: Guide, readiness: Readiness): Promise<string | undefined> {
  g.ui.step('Runs');
  for (;;) {
    const listing = await command<Listing>(g, ['status'], { label: 'Read the runs' });
    if (!listing) { await retry(g); continue; }
    const active = listing.runs.filter(run => !ENDED.includes(run.state));
    const mine = active.filter(run => run.host === readiness.host);
    if (active.length > mine.length) g.ui.note(`${active.length - mine.length} unfinished run(s) belong to another host. The guide does not change them.`);
    if (!mine.length) { g.ui.say('This host has no unfinished run.'); return undefined; }
    const choice = await g.ui.select<string>('This host has an unfinished run. What do you want to do?', [
      ...mine.map(run => ({ value: run.id, label: `Continue ${run.id}`, hint: run.state })),
      { value: 'new', label: 'Start a new request' }, stop,
    ]);
    if (choice === 'stop') throw new GuideStop();
    return choice === 'new' ? undefined : choice;
  }
}

async function project(g: Guide): Promise<ProjectCheck> {
  g.ui.step('Project');
  for (;;) {
    const check = await command<ProjectCheck>(g, ['project', 'check'], { label: 'Check the project in this folder' });
    if (!check) { await retry(g); continue; }
    const context = check.agentContext;
    g.ui.good(`${check.project.repository} at revision ${check.base.slice(0, 12)}`);
    g.ui.say('The Scout reads the request, the project checks and these committed files:');
    for (const file of context.files) g.ui.say(`  ${file.path}  ${file.bytes} bytes${file.required ? '' : '  (optional)'}`);
    g.ui.note(`  ${context.bytes} of ${context.limitBytes} bytes. The request and the instructions also use this limit.`);
    if (context.omitted.length) g.ui.warn(`${context.omitted.length} optional file(s) do not fit: ${context.omitted.slice(0, 8).join(', ')}${context.omitted.length > 8 ? ', …' : ''}`);
    g.ui.note('To add a file, commit it and add its path to modelExecution.task.paths in aegean.json.');
    const choice = await g.ui.select('Is this the correct project and file list?', [{ value: 'yes', label: 'Yes, continue' }, { value: 'again', label: 'Check the project again' }, stop]);
    if (choice === 'stop') throw new GuideStop();
    if (choice === 'yes') return check;
  }
}

async function writeRequest(g: Guide): Promise<string | undefined> {
  const folder = join(g.state, 'requests');
  await privateDirectory(folder, true);
  const path = join(folder, `request-${new Date(g.now()).toISOString().replace(/[:.]/g, '-')}.md`);
  await writeFile(path, REQUEST_TEMPLATE, { mode: 0o600, flag: 'wx' });
  if (!await g.edit(path)) {
    g.ui.say(`No editor is set in VISUAL or EDITOR. Write the request in this file: ${path}`);
    if (await g.ui.select('Is the request complete?', [{ value: 'yes', label: 'Yes, the file is saved' }, stop]) === 'stop') throw new GuideStop();
  }
  const text = (await readBoundedEvidenceFile(path, REQUEST_MAX_BYTES)).toString('utf8');
  if (hasRequestText(text)) return path;
  g.ui.warn(`The request has no text. The file stays at ${path}`);
  return undefined;
}

function hasRequestText(text: string): boolean {
  const content = text.replaceAll('\r\n', '\n').trim();
  return content !== '' && content !== REQUEST_TEMPLATE.trim();
}

/** Requests that the guide saved, newest first. Links, empty requests and unreadable files are left out. */
async function savedRequests(g: Guide): Promise<Choice<string>[]> {
  const folder = join(g.state, 'requests');
  // The same check as the request writers: a linked or shared folder is not read.
  try { await privateDirectory(folder); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') g.ui.warn(`The saved requests are not shown: ${(error as Error).message}`);
    return [];
  }
  const names = await readdir(folder).catch(() => [] as string[]);
  const found: { path: string; title: string; modified: number }[] = [];
  for (const name of names.filter(name => name.endsWith('.md'))) {
    const path = join(folder, name);
    try {
      const info = await lstat(path);
      if (!info.isFile() || !displaySafe(name)) continue;
      const text = (await readBoundedEvidenceFile(path, REQUEST_MAX_BYTES)).toString('utf8');
      if (!hasRequestText(text)) continue;
      found.push({ path, title: requestTitle(text) ?? name, modified: info.mtimeMs });
    } catch { continue; }
  }
  return found.sort((a, b) => b.modified - a.modified).slice(0, SAVED_REQUEST_CHOICES).map(request => ({
    value: request.path, label: `Review ${request.title}`,
    hint: `${basename(request.path)}, ${new Date(request.modified).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`,
  }));
}

/** Read the selected file again. The menu title can predate an edit. */
async function reviewSavedRequest(g: Guide, path: string, project: ProjectCheck): Promise<string | undefined> {
  let bytes: Buffer, text: string;
  try {
    await privateDirectory(join(g.state, 'requests'));
    bytes = await readBoundedFile(path, REQUEST_MAX_BYTES, { description: 'saved request' });
    text = decodeRequest(bytes);
    if (!hasRequestText(text)) throw new Error('the request has no text');
    // Keep normal Markdown spacing. A lone CR or another control could hide text on the terminal.
    if (!displaySafe(text.replace(/\r\n|\n|\t/g, '')) || text.slice(1).includes('\uFEFF'))
      throw new Error('the request contains a character that cannot be shown safely');
  } catch (error) {
    g.ui.bad(`Cannot review the saved request. ${clean((error as Error).message)}`);
    return undefined;
  }

  await g.ui.page('Saved request', text);
  g.ui.say(`Preparation creates a run for ${project.project.repository} at ${project.base.slice(0, 12)}, or reuses a matching run. It makes no model call.`);
  g.ui.note('The guide then shows the run and its next steps. For a new run, you authorise a pilot if required and choose when to draft the specification.');
  const next = await g.ui.select('What do you want to do with this request?', [
    stop, { value: 'prepare', label: 'Prepare the run' }, { value: 'back', label: 'Choose another request' },
  ]);
  if (next === 'stop') throw new GuideStop();
  return next === 'prepare' ? digest(bytes) : undefined;
}

async function request(g: Guide, project: ProjectCheck): Promise<string | undefined> {
  g.ui.step('Request');
  g.ui.say('Describe an idea, or use a request that gives the goal, the limits and the tests of success. The Scout proposes the design.');
  for (;;) {
    const saved = await savedRequests(g);
    const source = await g.ui.select<string>('Where is the request?', [
      { value: 'idea', label: 'Describe your idea', hint: `Aegean asks up to ${DEFINITION_LIMITS.maxQuestions} questions and writes the request; up to ${DEFINITION_LIMITS.maxModelCalls} Claude calls` },
      ...saved,
      { value: 'file', label: saved.length ? 'Use another request file' : 'Use a request file', hint: 'type its path' },
      { value: 'write', label: 'Write the request now', hint: 'opens your editor' }, stop,
    ]);
    if (source === 'stop') throw new GuideStop();
    let path: string | undefined;
    let guards: string[] = [];
    if (saved.some(choice => choice.value === source)) {
      const reviewed = await reviewSavedRequest(g, source, project);
      if (!reviewed) continue;
      path = source;
      guards = ['--expect-digest', reviewed, '--expect-base', project.base];
    } else if (source === 'idea') {
      const approved = await describeIdea({ ui: g.ui, state: g.state, signal: g.signal, expectedContext: project.agentContext.digest, run: <T>(args: string[], mode: Mode) => command<T>(g, args, mode) });
      if (!approved) continue;
      if (!approved.prepare) throw new GuideStop();
      path = approved.request;
      guards = ['--expect-digest', approved.digest, '--expect-base', approved.base];
    } else if (source === 'write') {
      path = await writeRequest(g);
    } else {
      path = resolve(expandHome(await g.ui.text('Path of the request file', { paths: true, validate: value => value ? undefined : 'Give a path.' })));
    }
    if (!path) continue;
    const prepared = await command<Prepared>(g, ['prepare', '--request', path, ...guards], { label: 'Prepare the run' });
    if (!prepared) {
      if (guards.length) return undefined;
      continue;
    }
    g.ui.good(`${prepared.id}${prepared.reused ? ' is the existing run for this request' : ' is ready'}. No model call occurred.`);
    return prepared.id;
  }
}

async function savedLimits(g: Guide, path: string) {
  try { return PilotLimitsSchema.parse(JSON.parse((await readBoundedEvidenceFile(path, 8192)).toString('utf8'))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') g.ui.warn(`The saved limits file is not valid and is not used: ${path}`);
    return undefined;
  }
}

async function authorise(g: Guide, id: string): Promise<void> {
  const own = join(g.state, 'pilot-limits.json'), saved = await savedLimits(g, own);
  const faults = saved ? LIMIT_FIELDS.flatMap(field => { const fault = limitFault(field.key, saved[field.key]); return fault ? [`${field.key} ${saved[field.key]}: ${fault}`] : []; }) : [];
  g.ui.say('The limits apply to this run only. One run has one authorisation; you cannot replace or extend it.');
  g.ui.say('The authorisation must stay valid during your specification review and each later stage. An expired run can only be cancelled.');
  g.ui.note('Token allowances stay in the project aegean.json. The authorisation shows them.');
  if (faults.length) g.ui.warn(`The saved limits cannot finish a run. ${faults.join(' ')}`);
  const choices: Choice<'use' | 'enter' | 'file' | 'back'>[] = [
    ...(saved && !faults.length ? [{ value: 'use', label: 'Use the saved limits', hint: LIMIT_FIELDS.map(field => `${field.key} ${saved[field.key]}`).join(', ') } as const] : []),
    { value: 'enter', label: saved ? 'Enter other limits' : 'Enter the limits', hint: `saved in ${own}` },
    { value: 'file', label: 'Use a limits file' }, { value: 'back', label: 'Go back' },
  ];
  const source = await g.ui.select('Which limits apply to this pilot?', choices);
  if (source === 'back') return;
  let path = own;
  if (source === 'file') path = resolve(expandHome(await g.ui.text('Path of the limits file', { paths: true, validate: value => value ? undefined : 'Give a path.' })));
  if (source === 'enter') {
    const limits: Record<string, number> = { schemaVersion: 1 };
    for (const field of LIMIT_FIELDS) {
      // A saved value that cannot finish a run starts again from the recommended value.
      const initial = saved && !limitFault(field.key, saved[field.key]) ? saved[field.key] : field.initial;
      limits[field.key] = Number(await g.ui.text(field.question, { initial: String(initial), validate: value => /^\d{1,6}$/.test(value) ? limitFault(field.key, Number(value)) : 'Give a whole number.' }));
    }
    try { parsePilotLimits(limits, g.now()); }
    catch (error) { g.ui.bad(error instanceof ZodError ? error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ') : (error as Error).message); return; }
    await atomicJson(own, limits);
  }
  g.ui.note('Aegean now shows the exact authorisation and the limits. Read them. Type the confirmation yourself.');
  if (await command(g, ['authorize-pilot', '--run', id, '--limits', path], 'terminal')) g.ui.good('The pilot is authorised. No model call occurred.');
}

/** The longest line of model text that the summary of a drafted specification shows. */
const SUMMARY_LINE = 120;
const oneLine = (text: string) => { const safe = clean(text); return safe.length > SUMMARY_LINE ? `${safe.slice(0, SUMMARY_LINE - 1)}…` : safe; };

/** The summary of a drafted specification. It comes from the committed revision, never from the worktree. */
function describeDraft(g: Guide, reviewed: Reviewed | undefined, complete: boolean): void {
  if (!reviewed) { g.ui.warn('The guide shows the specification only after it verifies the recorded revision.'); return; }
  const s = reviewed.summary, n = s.requirements.length, paths = s.allowedPaths.length;
  g.ui.say(`What will be built: ${oneLine(buildLine(s))}`);
  if (!complete) { if (s.advice) g.ui.warn(s.advice); return; }
  g.ui.say(`${n} ${n === 1 ? 'requirement' : 'requirements'} for the test writer. The Builder may change ${paths} ${paths === 1 ? 'path' : 'paths'}.`);
  for (const fault of [s.requirementsFault, s.allowedPathsFault]) if (fault) g.ui.bad(clean(fault));
  for (const group of s.warnings) {
    g.ui.warn(`${group.heading}:`);
    for (const item of group.items) g.ui.say(`  - ${clean(item)}`);
  }
  if (s.advice) g.ui.note(s.advice);
  g.ui.note('Choose "Review in the browser" to read the complete specification. The page is read-only.');
  if (s.approvalMode !== 'local') g.ui.note('This project approves the specification by a comment on its pull request, not in the guide. The description of the draft pull request gives the exact comment.');
}

/** Shows the run. The complete text appears once for each state and specification revision; later it is short. */
function describe(g: Guide, status: RunStatus, facts: RunFacts, expiry: number | undefined, complete: boolean, reviewed: Reviewed | undefined): void {
  if (facts.pilotExpired) { for (const line of status.next ?? []) g.ui.warn(line); return; }
  if (expiry !== undefined && !ENDED.includes(status.state)) {
    const minutes = Math.floor((expiry - g.now()) / 60_000);
    const text = `The pilot authorisation ends in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, at ${new Date(expiry).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. You cannot extend it.`;
    if (minutes < 15) g.ui.warn(`${text} After that time you can only cancel this run.`); else g.ui.note(text);
  }
  switch (status.state) {
    case 'requested':
      if (!status.pilot && !facts.acceptedRelease) g.ui.say('This release has no full acceptance. A pilot authorisation with limits is necessary before the first model call.');
      break;
    case 'spec-drafted': describeDraft(g, reviewed, complete); break;
    case 'paused': g.ui.warn(`The run paused: ${status.reason ?? 'no reason recorded; inspect the private diagnostic log'}`); break;
    case 'spec-approved': case 'tests-staged': case 'building': case 'verifying': case 'reviewing': case 'repair':
      g.ui.say('The specification is approved. The next stage makes model calls for the protected tests and the build.');
      g.ui.note('Full delivery remains under evaluation. Read the status document before you continue.');
      break;
    default:
  }
}

/** Gives the folder and each specification file as a path, for an editor outside the terminal. A missing file gets no path. */
async function showPaths(g: Guide, folder: string): Promise<void> {
  const present: string[] = [], absent: string[] = [];
  for (const file of SPEC_FILES) {
    const isFile = await lstat(join(folder, file)).then(info => info.isFile(), () => false);
    (isFile ? present : absent).push(file);
  }
  g.ui.say('Open the specification folder or a file in your editor:');
  g.ui.paths([folder, ...present.map(file => join(folder, file))]);
  if (absent.length) g.ui.note(`No file in this draft: ${absent.join(', ')}`);
  g.ui.note(RECORD_EDITS);
}

/** Shows the specification files one at a time. The cursor moves to the next file after each one. */
async function read(g: Guide, folder: string): Promise<void> {
  const seen = new Set<string>(); let initial: string = SPEC_FILES[0];
  for (;;) {
    const file = await g.ui.select<string>('Which file do you want to read?', [
      ...SPEC_FILES.map(name => ({ value: name, label: name, ...(seen.has(name) ? { hint: 'read' } : {}) })),
      { value: SHOW_PATHS, label: 'Show the file paths for my editor' },
      { value: '', label: 'Go back' },
    ], initial);
    if (!file) return;
    if (file === SHOW_PATHS) { await showPaths(g, folder); initial = ''; continue; }
    let text: string;
    try { text = (await readBoundedEvidenceFile(join(folder, file), 200_000)).toString('utf8'); }
    catch (error) { g.ui.bad(`Cannot read ${file}: ${(error as Error).message}`); continue; }
    // A control or direction character in a document shows as a marker, in the pager and in the fallback output.
    await g.ui.page(file, markUnsafe(text));
    seen.add(file); initial = SPEC_FILES[SPEC_FILES.indexOf(file as typeof SPEC_FILES[number]) + 1] ?? '';
  }
}

/**
 * Reads the verified summary of the recorded revision. The call echoes no command and shows no path.
 * Nothing means that the revision could not be verified; the command output gives the reason.
 */
async function readSummary(g: Guide, id: string): Promise<Reviewed | undefined> {
  const result = await command<ReviewPageResult>(g, ['review-page', '--run', id], { label: 'Read the recorded specification', echo: false });
  return result?.summary ? { specCommit: result.specCommit, summary: result.summary } : undefined;
}

/**
 * Writes the page of the recorded revision and opens it. The path appears whether the browser opens or not.
 * Nothing means that the command could not verify the recorded revision.
 */
async function openPage(g: Guide, id: string): Promise<ReviewPageResult | undefined> {
  const result = await command<ReviewPageResult>(g, ['review-page', '--run', id, '--open'], { label: 'Write the review page', echo: false });
  if (!result?.summary) return undefined;
  if (!result.path) g.ui.bad(`Cannot write the review page: ${clean(result.writeError ?? 'no reason given')}`);
  else {
    if (result.opened) g.ui.good('The review page is open in your browser. It is read-only.');
    else g.ui.warn('The browser did not open the page. Open this file in your browser:');
    g.ui.paths([result.path]);
  }
  return result;
}

async function runLoop(g: Guide, id: string, readiness: Readiness): Promise<void> {
  let described: string | undefined, reviewed: Reviewed | undefined, reviewedPilot: string | undefined;
  for (;;) {
    const status = await command<RunStatus>(g, ['status', '--run', id], { label: 'Read the run', echo: false });
    if (!status || status.error) { if (status?.error) g.ui.bad(`${status.error}: ${id}`); await retry(g); continue; }
    g.ui.step(`Run ${id.slice(-8)}: ${status.state}`);
    if (status.pilotState === 'unavailable' && !ENDED.includes(status.state)) {
      g.ui.warn('The pilot record is unavailable. Inspect it on the owner host.');
      return;
    }
    if (status.state === 'paused' && status.blocked) {
      g.ui.warn(status.blocked);
      for (const step of status.next ?? []) g.ui.say(step);
      return;
    }
    if (status.state !== 'spec-drafted') reviewed = undefined;
    else {
      // Keep the summary that the operator saw until the recorded revision or its digest changes.
      // A change of the pilot record reads the verified limits again. The status field only starts the read; it is never a source.
      const pilot = JSON.stringify(status.pilot ?? null);
      if (reviewed && (reviewed.specCommit !== status.specCommit || reviewed.summary.digest !== status.spec)) {
        g.ui.warn('The specification changed after the summary that you saw. Read the new summary before you approve.');
        reviewed = undefined;
      } else if (reviewed && reviewedPilot !== pilot) reviewed = undefined;
      if (!reviewed) {
        reviewed = await readSummary(g, id); reviewedPilot = pilot;
        // A revision recorded between the two reads. The operator chooses Try again; the guide never loops by itself.
        if (reviewed && (reviewed.specCommit !== status.specCommit || reviewed.summary.digest !== status.spec)) {
          g.ui.warn('The specification changed while the guide read it. Choose "Try again" to read the new revision.');
          reviewed = undefined;
        }
      }
    }
    // At spec-drafted the expiry comes from the verified pilot record, never from the unverified status field.
    const limits = reviewed?.summary.limits;
    const expiry = status.state === 'spec-drafted' ? (limits?.kind === 'pilot' || limits?.kind === 'expired' ? limits.expiresAt : undefined)
      : status.pilot ? Date.parse(status.pilot.expiresAt) : undefined;
    const facts: RunFacts = { pilot: Boolean(status.pilot), pilotExpired: expiry !== undefined && expiry <= g.now(), acceptedRelease: readiness.fullWorkflowReady, specification: Boolean(status.specification), ...(reviewed ? { reviewed: reviewed.summary.approvalMode } : {}) };
    // A revision counts as described only after the guide showed its verified summary in full.
    const choices = runChoices(status.state, facts), revision = `${status.state} ${status.spec ?? ''} ${status.specCommit ?? ''} ${reviewed ? 'verified' : 'unverified'}`;
    describe(g, status, facts, expiry, revision !== described, reviewed); described = revision;
    if (!choices.length) {
      if (ENDED.includes(status.state)) g.ui.say(`This run is ${status.state}${status.reason ? `: ${status.reason}` : ''}. For new work, run: aegean guide`);
      else { g.ui.say('The guide ends at the specification approval. The next steps for this run are:'); for (const line of status.next ?? []) g.ui.say(`  - ${line}`); }
      return;
    }
    let action: RunAction = await g.ui.select('What do you want to do?', choices);
    if (action === 'more') action = await g.ui.select('More choices', moreChoices(facts));
    if (action === 'stop') throw new GuideStop();
    if (action === 'authorise') await authorise(g, id);
    if (action === 'browser') {
      const opened = await openPage(g, id);
      // A failed verification or another revision removes the summary, and with it the approval choice.
      if (!opened || opened.specCommit !== reviewed?.specCommit || opened.digest !== reviewed.summary.digest) {
        if (reviewed) g.ui.warn('The guide could not confirm the revision that you saw. It reads the specification again.');
        reviewed = undefined;
      } else reviewed = { specCommit: opened.specCommit, summary: opened.summary }; // The page has the newest verified limits.
    }
    if (action === 'draft' || action === 'record' || action === 'continue') {
      const label = action === 'draft' ? 'The Scout drafts the specification' : action === 'record' ? 'Record the specification' : 'Continue the run';
      const result = await command<Resumed>(g, ['resume', '--run', id], { label });
      if (result?.blocked) g.ui.warn(result.blocked);
      if (result?.pr && result.action) g.ui.say(`Pull request ${result.pr}: ${result.action}`);
    }
    if (action === 'read' && status.specification) await read(g, status.specification);
    if (action === 'edit' && status.specification) {
      try { if (!await g.edit(status.specification)) g.ui.say(`No editor is set in VISUAL or EDITOR. Open this folder: ${status.specification}`); }
      catch (error) { g.ui.bad((error as Error).message); }
      g.ui.note(RECORD_EDITS);
    }
    if (action === 'approve' && reviewed) {
      g.ui.note('Aegean now shows the request and the exact specification change. Read them. Type the confirmation yourself.');
      // The approval refuses a commit other than the one that the operator reviewed.
      if (await command(g, ['approve', '--run', id, '--expect-commit', reviewed.specCommit], 'terminal')) g.ui.good('The specification is approved. The approval names this exact revision.');
    }
    if (action === 'cancel' && await g.ui.select(`Cancel ${id}? You cannot continue a cancelled run.`, [{ value: 'no', label: 'Keep the run' }, { value: 'yes', label: 'Cancel the run' }]) === 'yes')
      await command(g, ['cancel', '--run', id], { label: 'Cancel the run' });
  }
}

/**
 * Interactive route from the host check to the specification approval.
 * It adds no permission: it selects and runs the existing commands, and each human decision keeps its typed confirmation.
 */
export async function guide(g: Guide): Promise<GuideOutcome> {
  let run: string | undefined;
  try {
    g.ui.banner('Aegean guide', [
      'The guide runs the installed commands for you and shows each command.',
      'It covers the host check, the project check, the request, the pilot authorisation and the specification review.',
      'You type each approval yourself. Ctrl-C stops the guide; a run keeps its state.',
    ]);
    const readiness = await host(g);
    run = await chooseRun(g, readiness);
    while (!run) {
      const checked = await project(g);
      try { run = await request(g, checked); }
      catch (error) {
        if (!(error instanceof ProjectPreviewChanged)) throw error;
        g.ui.warn(error.message);
      }
    }
    await runLoop(g, run, readiness);
    return { ...(run ? { run } : {}), interrupted: false };
  } catch (error) {
    if (!(error instanceof GuideStop)) throw error;
    g.ui.say(`\nThe guide stopped.${run ? ` Run ${run} keeps its state.` : ''}`);
    g.ui.note(`To continue, run: aegean guide${run ? `\nTo inspect the run: aegean status --run ${run}` : ''}`);
    return { ...(run ? { run } : {}), interrupted: error.interrupted };
  }
}
