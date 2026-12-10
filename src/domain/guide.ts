import { POLICY } from './workflow-policy.js';
import { TERMINAL_STATES, type State } from './run.js';
import { REVIEW_NOTES } from './scout.js';
import { ALLOWED_PATHS } from './allowed-paths.js';

/** Terminal port of the interactive guide. An adapter draws it; tests script it. */
export interface Choice<T extends string> { value: T; label: string; hint?: string }
export interface TextOptions { initial?: string; paths?: boolean; validate?: (value: string) => string | undefined }
export interface GuideUi {
  banner(title: string, lines: string[]): void;
  step(title: string): void;
  say(text: string): void;
  note(text: string): void;
  good(text: string): void;
  warn(text: string): void;
  bad(text: string): void;
  /** The cursor starts on the choice with the initial value, or on the first choice. */
  select<T extends string>(question: string, choices: Choice<T>[], initial?: T): Promise<T>;
  text(question: string, options?: TextOptions): Promise<string>;
  task<T>(label: string, work: () => Promise<T>): Promise<T>;
  /** Shows a long text. It returns only after the operator closes the text. */
  page(title: string, text: string): Promise<void>;
  /** Shows file paths for another program, such as an editor. Each path is complete on its own line. */
  paths(paths: string[]): void;
  /** Shows a text exactly as given, without wrap or trim, for a text that the operator approves. */
  verbatim(text: string): void;
}
/** The operator left the guide. A run keeps its recorded state. */
export class GuideStop extends Error { constructor(readonly interrupted = false) { super('guide stopped'); } }

export const ENDED: readonly string[] = TERMINAL_STATES;
export const SPEC_FILES = [REVIEW_NOTES, 'proposal.md', 'specs/contract/spec.md', ALLOWED_PATHS, 'design.md', 'tasks.md'] as const;
export const REQUEST_TEMPLATE = '# Goal\n\n\n# Limits\n\n\n# Tests of success\n\n';
/** The most saved requests that the guide offers. Older requests stay available by path. */
export const SAVED_REQUEST_CHOICES = 5;

/** The title of a request: its first heading, unless that heading is a template section. */
export function requestTitle(text: string): string | undefined {
  const heading = /^#\s+(.+?)\s*$/m.exec(text)?.[1]?.replace(/^request:\s*/i, '');
  if (!heading || /^(goal|limits|tests of success)$/i.test(heading)) return undefined;
  return heading.length > 60 ? `${heading.slice(0, 59)}…` : heading;
}

/** The model calls of one run without a repair: the Scout, the test Auditor, the Builder and the review Auditor. A repair adds a Builder call and a review call. */
export const RUN_MODEL_CALLS = 4;
/** The shortest expiry that the guide accepts. The authorisation must last through the Scout draft, the human review and the build. */
export const MIN_EXPIRY_MINUTES = 120;

/** Start values for the limits questions. The policy owns each maximum; the operator reviews each value. */
export const LIMIT_FIELDS = [
  { key: 'expiresInMinutes', question: `Minutes until the authorisation expires; it must last through your specification review and the build (${MIN_EXPIRY_MINUTES} to 1440)`, initial: 1440 },
  { key: 'maxModelCalls', question: `Model calls (${RUN_MODEL_CALLS} to ${POLICY.maxModelCalls})`, initial: POLICY.maxModelCalls },
  { key: 'activeMinutes', question: `Active minutes (1 to ${POLICY.activeTimeoutMs / 60_000})`, initial: POLICY.activeTimeoutMs / 60_000 },
  { key: 'maxRepairs', question: `Code repairs (0 to ${POLICY.maxRepairs})`, initial: POLICY.maxRepairs },
  { key: 'maxRevisions', question: `Human revisions (0 to ${POLICY.maxRevisions})`, initial: POLICY.maxRevisions },
] as const;

/**
 * Why a limit cannot take one run from the draft to publication, or undefined. The guide refuses such a limit;
 * a limits file for aegean authorize-pilot keeps the schema bounds only.
 */
export function limitFault(key: typeof LIMIT_FIELDS[number]['key'], value: number): string | undefined {
  if (key === 'expiresInMinutes' && value < MIN_EXPIRY_MINUTES) return `Give at least ${MIN_EXPIRY_MINUTES} minutes. The authorisation must last through the Scout draft, your specification review and the build; an expired run can only be cancelled.`;
  if (key === 'maxModelCalls' && value < RUN_MODEL_CALLS) return `Give at least ${RUN_MODEL_CALLS}. One run makes ${RUN_MODEL_CALLS} model calls: the Scout, the test Auditor, the Builder and the review Auditor. Each repair adds 2.`;
  return undefined;
}

/**
 * The meaning of one host check result. A release that is not accepted is information, not a host fault:
 * a pilot authorisation covers one run without it.
 */
export function checkLevel(check: { name: string; ok: boolean }): 'pass' | 'fail' | 'info' {
  return check.ok ? 'pass' : check.name === 'release-acceptance' ? 'info' : 'fail';
}

/** A failed host check that one installed command can correct. Other checks need the operations guide. */
export function checkFix(name: string): { label: string; command: string[]; terminal: boolean } | undefined {
  if (name === 'claude-subscription') return { label: 'Log in to Claude', command: ['auth', 'login', 'claude'], terminal: true };
  if (name === 'codex-subscription') return { label: 'Log in to Codex', command: ['auth', 'login', 'codex'], terminal: true };
  if (name === 'verifier-vm') return { label: 'Start the verifier', command: ['verifier', 'start'], terminal: false };
  if (name === 'pilot-prerequisites') return { label: 'Qualify this host for this release', command: ['qualify'], terminal: false };
  return undefined;
}

export type RunAction = 'authorise' | 'draft' | 'browser' | 'read' | 'edit' | 'record' | 'approve' | 'more' | 'again' | 'continue' | 'cancel' | 'stop' | 'back';
export interface RunFacts {
  pilot: boolean; pilotExpired: boolean; acceptedRelease: boolean; specification: boolean;
  /** At spec-drafted: the guide verified the recorded revision and shows its summary. The value is the frozen approval mode. */
  reviewed?: 'local' | 'github-comments';
}

// Menu labels and hints are ASCII and name no command: the terminal draws a compact menu only for ASCII rows.
const STOP: Choice<RunAction> = { value: 'stop', label: 'Stop here', hint: 'the run keeps its state' };
const CANCEL: Choice<RunAction> = { value: 'cancel', label: 'Cancel this run', hint: 'you cannot continue a cancelled run' };

/**
 * The choices that the guide offers for a run state, most likely first.
 * Guidance only: each choice runs an existing command, and that command keeps its gate.
 * States after specification approval have no menu here; the guide prints nextSteps for them.
 */
export function runChoices(state: State, facts: RunFacts): Choice<RunAction>[] {
  if (ENDED.includes(state)) return [];
  if (facts.pilotExpired) return [CANCEL, STOP];
  switch (state) {
    case 'requested': return facts.pilot || facts.acceptedRelease
      ? [{ value: 'draft', label: 'Draft the specification', hint: 'one model call' }, STOP, CANCEL]
      : [{ value: 'authorise', label: 'Authorise a pilot for this run', hint: 'no model call' }, STOP, CANCEL];
    case 'spec-drafted': return facts.reviewed
      ? [
        { value: 'browser', label: 'Review in the browser', hint: 'a read-only page' },
        // A project with comment approval approves on its pull request; the terminal approval refuses that mode.
        ...(facts.reviewed === 'local' ? [{ value: 'approve', label: 'Approve this specification', hint: 'you type the confirmation' } as const] : []),
        { value: 'more', label: 'More choices', hint: 'read here, edit, record edits, cancel' },
        STOP,
      ]
      : [{ value: 'again', label: 'Try again', hint: 'read the recorded specification' }, { value: 'more', label: 'More choices', hint: 'read here, edit, record edits, cancel' }, STOP];
    case 'paused': return [{ value: 'continue', label: 'The cause is corrected: continue the run' }, STOP, CANCEL];
    // Just after approval the next step is the most likely choice. In a later stage Enter stops, as it did before.
    case 'spec-approved': return [{ value: 'continue', label: 'Continue to the tests and the build', hint: 'model calls' }, STOP, CANCEL];
    case 'tests-staged': case 'building': case 'verifying': case 'reviewing': case 'repair':
      return [STOP, { value: 'continue', label: 'Continue to the tests and the build', hint: 'model calls' }, CANCEL];
    default: return [];
  }
}

/** The less frequent choices for a drafted specification. A run of another host has no folder to read or edit. */
export function moreChoices(facts: RunFacts): Choice<RunAction>[] {
  return [
    ...(facts.specification ? [
      { value: 'read', label: 'Read a specification file here', hint: `start with ${REVIEW_NOTES}` } as const,
      { value: 'edit', label: 'Open the specification folder in my editor' } as const,
    ] : []),
    { value: 'record', label: 'Record my edits to the specification' },
    CANCEL,
    { value: 'back', label: 'Go back' },
  ];
}
