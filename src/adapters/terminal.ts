import { createInterface } from 'node:readline/promises';
import { emitKeypressEvents, clearScreenDown, moveCursor, cursorTo } from 'node:readline';
import { stripVTControlCharacters, styleText } from 'node:util';
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Readable, Writable } from 'node:stream';
import { GuideStop, type Choice, type GuideUi, type TextOptions } from '../domain/guide.js';
import { brandLines } from './brand.js';
import { unsafeCharacters } from '../domain/visible-text.js';

type Input = Readable & { isTTY?: boolean; setRawMode?: (mode: boolean) => unknown };
type Output = Writable & { isTTY?: boolean; columns?: number; rows?: number };
const rowWidth = (output: Output) => Math.max(1, (output.columns || 80) - 1);
interface Key { name?: string; ctrl?: boolean; sequence?: string }
type Colour = Parameters<typeof styleText>[0];

/**
 * Removes terminal control sequences and control characters. Results contain text from processes, repositories
 * and models, which must not move the cursor, clear the screen, change the window title or hide a link.
 */
export function clean(text: string, multiline = false): string {
  const safe = stripVTControlCharacters(text).replace(/\r\n?/g, '\n').replaceAll('\t', '  ').replace(unsafeCharacters(), character => character === '\n' ? character : '');
  return multiline ? safe : safe.replace(/\s*\n\s*/g, ' ');
}

export const expandHome = (path: string): string => path === '~' ? homedir() : path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;

/** Tab completion for a path question. A failed directory read gives no suggestion. */
export function completePath(line: string): [string[], string] {
  const open = line.endsWith('/') || line === '';
  const base = open ? '' : basename(line), prefix = line.slice(0, line.length - base.length);
  try {
    const directory = open ? expandHome(line) || '.' : dirname(expandHome(line));
    return [readdirSync(directory, { withFileTypes: true }).filter(entry => entry.name.startsWith(base)).map(entry => prefix + entry.name + (entry.isDirectory() ? '/' : '')), line];
  } catch { return [[], line]; }
}

/**
 * Breaks a long line at spaces. A list item keeps its indent on each new line. A word longer than the width can also
 * break after a comma, as in `tools=[a,b,c]`; a part without a comma stays whole, so a path or a digest is never cut.
 * A command line (`$ ...`) stays on one line, so that a copy of it is complete.
 */
export function wrap(text: string, width: number): string {
  return text.split('\n').map(line => {
    const lead = /^\s*(?:[-*] |\d+\. )?/.exec(line)![0];
    if (line.length <= width || lead.length > width / 2 || line.startsWith('$ ')) return line;
    const indent = ' '.repeat(lead.length), lines: string[] = []; let current = '';
    const parts = line.slice(lead.length).split(' ').flatMap(word => (indent.length + word.length > width ? word.split(/(?<=,)/) : [word])
      .map((part, n) => ({ part, gap: n ? '' : ' ' })));
    for (const { part, gap } of parts) {
      if (current && indent.length + current.length + gap.length + part.length > width) { lines.push(current); current = part; }
      else current = current ? current + gap + part : part;
    }
    return [...lines, current].map((part, n) => (n ? indent : lead) + part).join('\n');
  }).join('\n');
}

/** Shows a text in the operator's pager (PAGER, or less). False means that the pager did not show it. */
export async function openPager(text: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    const child = spawn('/bin/sh', ['-c', env.PAGER || 'less'], { stdio: ['pipe', 'inherit', 'inherit'], env });
    child.once('error', () => resolve(false));
    child.once('exit', code => resolve(code === 0));
    // The operator can close the pager before it reads all of the text.
    child.stdin.on('error', () => undefined);
    child.stdin.end(text);
  });
}

/** Terminals that draw an OSC 8 link. Other terminals show only the text; many of them detect an absolute path. */
const LINK_TERMINALS = ['iTerm.app', 'vscode', 'WezTerm', 'ghostty'];

/** A local file path as a link that opens the file. Over SSH the link would name a path on the wrong computer. */
export function fileLink(path: string, env: NodeJS.ProcessEnv = process.env): string {
  const links = !env.SSH_CONNECTION && (LINK_TERMINALS.includes(env.TERM_PROGRAM ?? '') || Boolean(env.KITTY_WINDOW_ID));
  return links ? `\x1b]8;;${pathToFileURL(path).href}\x1b\\${path}\x1b]8;;\x1b\\` : path;
}

/** Opens the operator's own editor on a private file or folder. Never use for candidate code. */
export async function openEditor(path: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const editor = env.VISUAL || env.EDITOR;
  if (!editor) return false;
  await new Promise<void>((resolve, reject) => {
    const child = spawn('/bin/sh', ['-c', `${editor} "$1"`, 'sh', path], { stdio: 'inherit', env });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`the editor stopped with ${signal ?? code}`)));
  });
  return true;
}

/** A compact menu redraws complete rows. A larger menu stays in scrollback and only its choice number moves. */
function selectionMenu<T extends string>(output: Output, question: string, choices: Choice<T>[], paint: (colour: Colour, text: string) => string) {
  const title = clean(question);
  const items = choices.map(({ label, hint }, n) => ({
    label: clean(label), prefix: ` ${n + 1}. `, hint: hint ? `  (${clean(hint)})` : '',
  }));
  const controls = '  Up/Down or a number to move. Enter to select. Ctrl-C to stop.';
  const lines = [`? ${title}`, ...items.map(item => ` ${item.prefix}${item.label}${item.hint}`), controls];
  const width = () => rowWidth(output);
  let columns = output.columns, rows = output.rows, drawn = 0;
  // The terminal wraps a long row itself. A row of exactly the terminal width is left out: terminals differ on where
  // the cursor goes after it, so its row count is not certain.
  const physical = (line: string) => Math.max(1, Math.ceil(line.length / columns!));
  const fits = () => Boolean(columns && rows && lines.every(line => /^[ -~]*$/.test(line) && (line.length === 0 || line.length % columns! !== 0))
    && lines.reduce((sum, line) => sum + physical(line), 0) < rows!);
  let compact = fits();
  let listed = false;

  function clear() {
    if (columns !== output.columns || rows !== output.rows) {
      // A resize can reflow the previous frame. Its old row count cannot locate the menu now.
      compact = false;
      columns = output.columns;
      rows = output.rows;
    } else if (drawn) {
      moveCursor(output, 0, -drawn);
      cursorTo(output, 0);
      clearScreenDown(output);
    }
    drawn = 0;
  }

  return {
    draw(index: number) {
      clear();
      if (compact) {
        const frame = [`${paint('cyan', '?')} ${paint('bold', title)}`, ...items.map((item, n) => {
          const label = item.prefix + item.label;
          return (n === index ? paint(['bold', 'cyan'], '❯' + label) : ' ' + label) + paint('dim', item.hint);
        }), paint('dim', controls)];
        output.write(frame.join('\n') + '\n');
        // The frame has the same text as lines; the colours add no column.
        drawn = lines.reduce((sum, line) => sum + physical(line), 0);
      } else {
        if (!listed) {
          output.write(lines.map(line => wrap(line, width())).join('\n') + '\n');
          listed = true;
        }
        const number = String(index + 1), indicator = `Current choice ${number}`;
        output.write(paint(['bold', 'cyan'], indicator.length <= width() ? indicator : number) + '\n');
        drawn = 1;
      }
    },
    close(chosen?: number) {
      clear();
      if (chosen !== undefined) {
        const answer = wrap(`${title} ${items[chosen]!.label}`, Math.max(1, width() - 2));
        output.write(`${paint('green', '✔')} ${answer.replaceAll('\n', '\n  ')}\n`);
      }
    },
  };
}

/**
 * Draws the guide on an interactive terminal. It has no unattended mode:
 * the guide leads to human decisions, and an agent must not operate it.
 */
export function terminalUi(input: Input = process.stdin, output: Output = process.stdout, pager: (text: string) => Promise<boolean> = openPager, env: NodeJS.ProcessEnv = process.env): GuideUi {
  if (!input.isTTY || !output.isTTY) throw new Error('The guide requires the operator at an interactive terminal. Use aegean status for the next step, or aegean help for the commands');
  const paint = (colour: Colour, text: string) => styleText(colour, text, { stream: output });
  let spinner: { clear(): void; draw(): void } | undefined;
  const print = (text: string) => { spinner?.clear(); output.write(text + '\n'); spinner?.draw(); };
  const width = () => (output.columns && output.columns >= 20 ? output.columns : 80) - 1;
  const fit = (text: string, limit = width()) => text.length > limit ? text.slice(0, Math.max(0, limit - 1)) + '…' : text;
  const marked = (mark: string, text: string) => print(`${mark} ${wrap(text, width() - 2).replaceAll('\n', '\n  ')}`);
  const ui: GuideUi = {
    banner(title, lines) { print(`\n${brandLines(width(), output).join('\n')}\n\n${paint('bold', title)}\n${paint('dim', wrap(lines.join('\n'), width()))}`); },
    step(title) {
      const heading = fit(title), rule = Math.max(0, Math.min(width(), 64) - heading.length - 1);
      print(`\n${paint(['bold', 'cyan'], heading)}${rule ? ` ${paint('dim', '─'.repeat(rule))}` : ''}`);
    },
    say(text) { print(wrap(text, width())); },
    note(text) { print(paint('dim', wrap(text, width()))); },
    good(text) { marked(paint('green', '✔'), text); },
    warn(text) { marked(paint('yellow', '!'), text); },
    bad(text) { marked(paint('red', '✖'), text); },
    async select<T extends string>(question: string, choices: Choice<T>[], initial?: T): Promise<T> {
      if (!choices.length) throw new Error('a question needs at least one choice');
      let index = Math.max(0, choices.findIndex(choice => choice.value === initial)), chosen = false;
      const menu = selectionMenu(output, question, choices, paint);
      const draw = () => menu.draw(index);
      emitKeypressEvents(input); input.setRawMode?.(true); input.resume(); draw();
      try {
        return await new Promise<T>((resolve, reject) => {
          const onKey = (text: string | undefined, key: Key = {}) => {
            const digit = /^[1-9]$/.test(text ?? '') ? Number(text) - 1 : -1;
            if (key.ctrl && key.name === 'c') finish(() => reject(new GuideStop(true)));
            else if (key.name === 'up' || key.name === 'k') { index = (index + choices.length - 1) % choices.length; draw(); }
            else if (key.name === 'down' || key.name === 'j') { index = (index + 1) % choices.length; draw(); }
            else if (digit >= 0 && digit < choices.length) { index = digit; draw(); }
            else if (key.name === 'return' || key.name === 'enter') finish(() => { chosen = true; resolve(choices[index]!.value); });
          };
          const onEnd = () => finish(() => reject(new GuideStop(true)));
          const finish = (settle: () => void) => { input.off('keypress', onKey); input.off('end', onEnd); settle(); };
          input.on('keypress', onKey); input.once('end', onEnd);
        });
      } finally {
        input.setRawMode?.(false); input.pause();
        menu.close(chosen ? index : undefined);
      }
    },
    async text(question: string, options: TextOptions = {}): Promise<string> {
      const prompt = createInterface({ input, output, ...(options.paths ? { completer: completePath } : {}) });
      const stop = new AbortController();
      prompt.once('SIGINT', () => stop.abort()); prompt.once('close', () => stop.abort());
      try {
        for (;;) {
          const answer = (await prompt.question(`${paint('cyan', '?')} ${paint('bold', question)}${options.initial ? paint('dim', ` (${options.initial})`) : ''}: `, { signal: stop.signal })).trim() || options.initial || '';
          const fault = options.validate?.(answer);
          if (!fault) return answer;
          output.write(`${paint('red', '✖')} ${fault}\n`);
        }
      } catch (error) {
        if (stop.signal.aborted) { output.write('\n'); throw new GuideStop(true); }
        throw error;
      } finally { prompt.close(); }
    },
    async task<T>(label: string, work: () => Promise<T>): Promise<T> {
      const frames = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏', started = Date.now(); let tick = 0;
      const seconds = () => `${Math.floor((Date.now() - started) / 1000)} s`;
      // One write for each frame, over the old text, with the cursor hidden: an erased line or a moving cursor flickers.
      const clear = () => { output.write('\r\x1b[K'); };
      const draw = () => {
        const elapsed = seconds(), frame = frames[tick % frames.length]!;
        const width = rowWidth(output), labelRoom = width - elapsed.length - 3;
        let line = frame;
        if (labelRoom > 0) line = `${frame} ${fit(label, labelRoom)} ${elapsed}`;
        else if (elapsed.length + 2 <= width) line = `${frame} ${elapsed}`;
        else if (elapsed.length <= width) line = elapsed;
        output.write(`\x1b[?25l\r${line}\x1b[K`);
      };
      const showCursor = () => { output.write('\x1b[?25h'); };
      process.once('exit', showCursor);
      spinner = { clear, draw }; draw();
      const timer = setInterval(() => { tick++; draw(); }, 120);
      const end = (mark: string) => { clearInterval(timer); process.off('exit', showCursor); spinner = undefined; output.write(`\r\x1b[K${mark} ${label} ${paint('dim', `(${seconds()})`)}\n\x1b[?25h`); };
      try { const value = await work(); end(paint('green', '✔')); return value; }
      catch (error) { end(paint('red', '✖')); throw error; }
    },
    async page(title: string, text: string): Promise<void> {
      const body = wrap(text.trimEnd(), width());
      if (await pager(`${title}  (Space: next page, q: close)\n\n${body}\n`)) { ui.good(`Read ${title}`); return; }
      // Without a pager the text stays on the screen until the operator answers.
      print(`\n${paint('bold', title)}\n\n${body}\n`);
      await ui.select(`End of ${title}`, [{ value: 'back', label: 'Go back' }]);
    },
    // A path is never wrapped: a break would make a copy or a click incomplete.
    paths(paths) { for (const path of paths) print(`  ${fileLink(path, env)}`); },
    // The terminal breaks a long line itself; no character of the text is changed or left out.
    verbatim(text) { print(text); },
  };
  return ui;
}
