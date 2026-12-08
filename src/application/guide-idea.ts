import { rm } from 'node:fs/promises';
import { digest } from '../domain/digest.js';
import { GuideStop, type Choice, type GuideUi } from '../domain/guide.js';
import { DEFINITION_LIMITS, OperatorText, type Answers, type Questions } from '../domain/definition.js';
import { inputFile } from './definition.js';

// The "Describe your idea" route of the guide: slice 1 of the guided specification.
// It reaches an effect only through the `define` commands, which the guide runs and prints.

type Mode = { label: string; echo?: boolean } | 'terminal';
/** Runs one installed command, as the guide does. Undefined means that the command failed and the guide showed why. */
export type RunCommand = <T>(args: string[], mode: Mode) => Promise<T | undefined>;
export interface IdeaRoute { ui: GuideUi; run: RunCommand; state: string; signal: AbortSignal; expectedContext: string }
export interface ApprovedRequest { request: string; digest: string; base: string; prepare: boolean }

interface Started { id: string; base: string; expiresAt: string }
interface Asked { questions: Questions }
interface Drafted { revision: 1 | 2; brief: string; base: string }
interface Accepted { request: string }

/** The fault of an operator line, or undefined. The text itself never appears in the message. */
export function lineFault(value: string): string | undefined {
  return OperatorText.safeParse(value).success ? undefined : `Give one line of 1 to ${DEFINITION_LIMITS.operatorChars} characters, without control characters.`;
}

/** Passes operator text to a command as a private file, never as an argument, and deletes the file afterwards. */
async function withInput<T>(r: IdeaRoute, name: string, text: string, body: (path: string) => Promise<T>): Promise<T> {
  const path = await inputFile(r.state, name, text);
  let result: T;
  try { result = await body(path); } finally { await rm(path, { force: true }); }
  if (r.signal.aborted) throw new GuideStop(true);
  return result;
}

/** The command has shown its error and the recovery hint. The error says whether the idea ended; the guide does not continue it. */
function stopped(ui: GuideUi): undefined {
  ui.note('The guide does not continue this idea. To try again, select "Describe your idea". The usage of each call stays recorded.');
  return undefined;
}

/**
 * From an idea to a saved request: the typed confirmation, the questions, the brief, one correction and the approval.
 * Undefined returns the guide to the request step.
 */
export async function describeIdea(r: IdeaRoute): Promise<ApprovedRequest | undefined> {
  const { ui } = r;
  ui.say(`Describe the change in a sentence or two. Aegean asks at most ${DEFINITION_LIMITS.maxQuestions} questions, then writes a short brief for you to approve.`);
  const idea = await ui.text('Your idea', { validate: lineFault });
  ui.note(`Aegean now shows the authorisation for up to ${DEFINITION_LIMITS.maxModelCalls} Claude calls. Read it. Type the confirmation yourself.`);
  const started = await withInput(r, 'idea', idea, path => r.run<Started>(['define', 'start', '--idea', path, '--expect-context', r.expectedContext], 'terminal'));
  if (!started) return undefined;
  const id = started.id;
  const asked = await r.run<Asked>(['define', 'questions', '--definition', id], { label: 'Claude reads the project and writes the questions' });
  if (!asked) return stopped(ui);
  if (!asked.questions.length) ui.say('Claude has no questions about this idea.');
  const answers: Answers = [];
  for (const [index, question] of asked.questions.entries()) {
    ui.step(`Question ${index + 1} of ${asked.questions.length}`);
    ui.say(question.question);
    ui.say(`Recommended: ${question.recommendation}`);
    ui.note(`Why: ${question.reason}`);
    const choice = await ui.select('Your answer', [{ value: 'accept', label: 'Accept the recommendation' }, { value: 'own', label: 'Give my own answer' }]);
    answers.push(choice === 'accept' ? { answer: question.recommendation, recommended: true } : { answer: await ui.text('Your answer', { validate: lineFault }), recommended: false });
  }
  let brief = await withInput(r, 'answers', JSON.stringify({ schemaVersion: 1, answers }), path => r.run<Drafted>(['define', 'brief', '--definition', id, '--answers', path], { label: 'Claude writes the brief' }));
  if (!brief) return stopped(ui);
  for (;;) {
    ui.step(`Brief, revision ${brief.revision}`);
    ui.verbatim(brief.brief);
    const choices: Choice<'approve' | 'correct' | 'stop'>[] = [
      { value: 'approve', label: 'Approve this brief', hint: 'it becomes the request; no model call' },
      ...(brief.revision === 1 ? [{ value: 'correct', label: 'Correct the brief', hint: 'one more Claude call; one correction only' } as const] : []),
      { value: 'stop', label: 'Stop here', hint: 'no request is saved' },
    ];
    const choice = await ui.select('Do you approve this brief?', choices);
    if (choice === 'stop') throw new GuideStop();
    if (choice === 'correct') {
      const correction = await ui.text('What should change? One line', { validate: lineFault });
      const revised = await withInput(r, 'correction', correction, path => r.run<Drafted>(['define', 'revise', '--definition', id, '--correction', path], { label: 'Claude redrafts the brief' }));
      if (!revised) return stopped(ui);
      brief = revised;
      continue;
    }
    // The digest of the exact text on the screen. The command refuses a saved brief with other bytes.
    const shown = digest(brief.brief);
    const accepted = await r.run<Accepted>(['define', 'accept', '--definition', id, '--revision', String(brief.revision), '--digest', shown], { label: 'Save the request' });
    if (!accepted) return undefined;
    ui.good(`The request is saved: ${accepted.request}`);
    const next = await ui.select('Do you want to prepare a run from this request now?', [
      { value: 'prepare', label: 'Prepare the run', hint: 'no model call; aegean prepare' },
      { value: 'stop', label: 'Stop here; the request is saved', hint: 'it appears in the saved requests' },
    ]);
    return { request: accepted.request, digest: shown, base: brief.base, prepare: next === 'prepare' };
  }
}
