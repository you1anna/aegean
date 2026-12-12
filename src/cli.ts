#!/usr/bin/env node
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { styleText } from 'node:util';
import { doctor, configure, binaries, acceptRelease, stateRoot, hostConfig } from './application/runtime.js';
import packageInfo from '../package.json' with { type: 'json' };
import { enrol } from './application/enrol.js';
import { start, resume, status, cancel } from './application/engine.js';
import { checked } from './adapters/process.js';
import { qualifyHost } from './application/qualification.js';
import { decide } from './application/decision-commands.js';
import { authorizeWindow, claimPilot, closeWindow, windowStatus } from './application/pilot-window.js';
import { migrateControl } from './application/control-migration.js';
import { recover } from './application/recovery.js';
import { approvedRequest, prepareRun } from './application/prepare.js';
import { startDefinition, askQuestions, draftBrief, reviseBrief, acceptBrief } from './application/definition.js';
import { checkProject, agentContext } from './application/project-check.js';
import { releaseInfo, authCommand, verifierCommand } from './application/operator.js';
import { parsePilotLimits } from './domain/pilot-limits.js';
import { parseArguments } from './application/cli-arguments.js';
import { reserveHost } from './adapters/host-activity.js';
import { OperatorLog, setOperatorLog, failureCode } from './adapters/operator-log.js';
import { readBoundedEvidenceFile } from './adapters/acceptance-evidence.js';
import { guide } from './application/guide.js';
import { reviewSpecification } from './application/review-page.js';
import { terminalUi, openEditor } from './adapters/terminal.js';
import { outputMode, renderResult, renderError, errorPayload, toJson, type View } from './application/cli-output.js';
import { REQUEST_MAX_BYTES } from './domain/run.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
async function readPilotLimits(path: string) {
  const bytes = await readBoundedEvidenceFile(resolve(path), 8192);
  // Parser errors can include private text from a file supplied by mistake.
  try { return parsePilotLimits(JSON.parse(bytes.toString('utf8'))); }
  catch { throw new Error('Invalid pilot limits file. Check its JSON fields and budget limits.'); }
}
const flag = (args: string[], name: string): string | undefined => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const requiredFlag = (args: string[], name: string): string => { const value = flag(args, name); if (!value || value.startsWith('--')) throw new Error(`${name} is required`); return value; };
const repeatedFlag = (args: string[], name: string): string[] => args.flatMap((arg, index) => {
  if (arg !== name) return [];
  const value = args[index + 1]; if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
  return [value];
});
const controller = new AbortController();
process.on('SIGINT', () => controller.abort()); process.on('SIGTERM', () => controller.abort());
/**
 * One command from validated arguments to its result. The command line and the guide both use this function,
 * so the diagnostic log, the host reservation and each gate are the same on both routes.
 */
async function dispatch(args: string[], report: (line: string) => void = line => console.error(line)): Promise<unknown> {
  const flagValue = (name: string) => flag(args, name), required = (name: string) => requiredFlag(args, name), repeated = (name: string) => repeatedFlag(args, name);
  const optional = (name: string): string | undefined => args.includes(name) ? required(name) : undefined;
  let log: OperatorLog | undefined;
  let hostRelease: (()=>Promise<void>) | undefined;
  try {
    if (['start','prepare','resume','cancel','recover','publish','define'].includes(args[0] ?? '')) {
      log = new OperatorLog(); setOperatorLog(log);
      const installed=await releaseInfo(root).catch(()=>undefined);
      log.event('begin', {command: args[0]!, ...(installed?.sourceCommit ? {release:installed.sourceCommit} : {})});
      report(`Private diagnostic log: ${log.path}`);
    }
    if (['start','prepare','cancel','recover','approve','publish','authorize-pilot','authorize-window','claim-pilot','close-window','revise','define'].includes(args[0] ?? '')) hostRelease=await reserveHost(stateRoot(),'execution',args[0]!);
    let result: unknown;
    switch (args[0]) {
      case 'guide': throw new Error('the guide cannot start from itself');
      case 'info': result = await releaseInfo(root); break;
      case 'auth': result = await authCommand(root,args[1] ?? '',args[2],controller.signal); break;
      case 'verifier': result = await verifierCommand(args[1] ?? '',controller.signal,args.includes('--confirm-stopped')); break;
      case 'project': if(args[1] !== 'check') throw new Error('Usage: aegean project check'); { const check = await checkProject(process.cwd(),controller.signal); result = { ...check, agentContext: await agentContext(check.repo, check.project, check.base, controller.signal) }; break; }
      case 'prepare': {
        const bytes = await readBoundedEvidenceFile(resolve(required('--request')),REQUEST_MAX_BYTES);
        const expected = optional('--expect-digest');
        if (!expected) { result = await prepareRun(process.cwd(),bytes.toString('utf8'),controller.signal); break; }
        result = await prepareRun(process.cwd(),approvedRequest(bytes,expected),controller.signal,{digest:expected,base:required('--expect-base')}); break;
      }
      case 'define': switch (args[1]) {
        case 'start': result = await startDefinition(root,process.cwd(),resolve(required('--idea')),controller.signal,undefined,optional('--expect-context')); break;
        case 'questions': result = await askQuestions(root,process.cwd(),required('--definition'),controller.signal); break;
        case 'brief': result = await draftBrief(root,process.cwd(),required('--definition'),resolve(required('--answers')),controller.signal); break;
        case 'revise': result = await reviseBrief(root,process.cwd(),required('--definition'),resolve(required('--correction')),controller.signal); break;
        case 'accept': result = await acceptBrief(process.cwd(),required('--definition'),Number(required('--revision')),required('--digest')); break;
        default: throw new Error('Usage: aegean define start|questions|brief|revise|accept');
      } break;
      case 'doctor': {
        const mode=optional('--require'); if(mode && !['prerequisites','full'].includes(mode)) throw new Error('--require must be prerequisites or full');
        const report=await doctor(root); result=report;
        if(mode && !(mode === 'full' ? report.fullWorkflowReady : report.prerequisitesReady)) process.exitCode=1;
        break;
      }
      case 'qualify': { const release=await reserveHost(stateRoot(),'execution','qualify'); try { result = await qualifyHost(root, stateRoot(), (await hostConfig()).host, controller.signal); } finally { await release(); } break; }
      case 'configure': result = await configure({ controlRemote: optional('--control-remote'), verifierCheckout: optional('--verifier-checkout'), image: optional('--image'), excludedRoots: repeated('--exclude') }); break;
      case 'accept-release': result = await acceptRelease(root, required('--manifest')); break;
      case 'enrol': result = await enrol(process.cwd(), flagValue('--config'), binaries(root).openspec, args.includes('--check')); break;
      case 'start': result = await start(root, process.cwd(), await readFile(required('--request'), 'utf8'), controller.signal); break;
      case 'authorize-pilot':
        if (optional('--limits')) { result=await decide(root,required('--run'),'pilot',await readPilotLimits(required('--limits')),controller.signal); break; }
        result = await decide(root, required('--run'), 'pilot', { expiresAt: Date.parse(required('--expires-at')), budget: { maxModelCalls: Number(required('--max-model-calls')), activeTimeoutMs: Number(required('--active-minutes')) * 60000, maxRepairs: Number(required('--max-repairs')), maxRevisions: Number(required('--max-revisions')) } }, controller.signal); break;
      case 'authorize-window':
        result = await authorizeWindow(root, required('--run'), await readPilotLimits(required('--limits')), Number(required('--max-runs')), controller.signal);
        break;
      case 'claim-pilot': result = await claimPilot(root, required('--window'), required('--run'), controller.signal); break;
      case 'window-status': result = await windowStatus(root, required('--window')); break;
      case 'close-window': result = await closeWindow(root, required('--window'), controller.signal); break;
      case 'approve': { const expectCommit = optional('--expect-commit'); result = await decide(root, required('--run'), 'approve', expectCommit ? { expectCommit } : {}, controller.signal); break; }
      case 'review-page': result = await reviewSpecification(root, required('--run'), args.includes('--open'), controller.signal); break;
      case 'publish':
        await decide(root, required('--run'), 'publish', {}, controller.signal);
        result = await resume(root, required('--run'), controller.signal); break;
      case 'revise': {
        const scope = required('--scope'); if (scope !== 'implementation' && scope !== 'contract') throw new Error('scope must be implementation or contract');
        result = await decide(root, required('--run'), 'revise', { scope }, controller.signal); break;
      }
      case 'migrate-control': result = await migrateControl(root, required('--approver'), controller.signal); break;
      case 'resume': result = await resume(root, required('--run'), controller.signal); break;
      case 'status': result = await status(root, flagValue('--run')); break;
      case 'cancel': result = await cancel(required('--run'), root); break;
      case 'recover': result = await recover(required('--run'), args.includes('--confirm-stopped'), root); break;
      case 'activate-routing': case 'deactivate-routing': case 'migrate-routing': case 'recover-routing':
        result = await checked(process.execPath, [join(root, 'scripts/install.mjs'), `--${args[0]}`, ...repeated('--project').flatMap(value => ['--project', value]), ...repeated('--project-path').flatMap(value => ['--project-path', value])], { timeoutMs: 60000, signal: controller.signal }); break;
      case 'uninstall': if(!args.includes('--confirm')) throw new Error('Uninstall requires --confirm; preserves records and creates a recovery backup'); result=await checked(process.execPath,[join(root,'scripts/uninstall.mjs'),'--confirm'],{timeoutMs:120000,signal:controller.signal}); break;
      case 'rollback': result = await checked(process.execPath, [join(root, 'scripts/install.mjs'), '--rollback'], { timeoutMs: 30000 }); break;
      case 'upgrade':
        result = await checked('/bin/sh', [join(resolve(required('--source')), 'scripts/bootstrap.sh')], { timeoutMs: 600000 }); break;
      case '--version': result = { version: packageInfo.version }; break;
      default: throw new Error(`unknown command: ${args[0]}`);
    }
    const summary=result && typeof result==='object' ? result as {id?:string;run?:{id?:string}} : undefined;
    const runId=summary?.id ?? summary?.run?.id ?? optional('--run');
    log?.event('complete',{command:args[0]!, ...(runId ? {run:runId} : {})});
    if(log) report(`Pilot note: command=${args[0]} run=${runId??'none'} result=completed log=${log.path}`);
    return result;
  } catch (error) {
    try { log?.event(controller.signal.aborted?'interrupted':'failed',{command:args[0]!,code:controller.signal.aborted?130:1,failure:failureCode((error as Error).message)}); } catch { report('Private diagnostic capture failed; inspect retained run records.'); }
    throw error;
  } finally { setOperatorLog(undefined); log?.close(); await hostRelease?.(); }
}

/** The width and the colours of one output stream. Colour follows NO_COLOR, FORCE_COLOR and the terminal. */
const view = (stream: NodeJS.WriteStream): View => ({
  width: (stream.columns && stream.columns >= 20 ? stream.columns : 80) - 1,
  paint: (style, text) => styleText(style, text, { stream }),
});
/** Text for an operator at a terminal; otherwise the JSON contract, unchanged. A result that cannot show as text still shows as JSON. */
function print(result: unknown): void {
  if (outputMode(args, process.stdout.isTTY === true) === 'text') {
    try { console.log(renderResult(result, view(process.stdout))); return; }
    catch (error) { console.error(`The result cannot show as text (${(error as Error).message}). The JSON form follows.`); }
  }
  const text = typeof result === 'string' ? result : toJson(result);
  if (text !== undefined) console.log(text);
}
// A reader that closes early, as in "aegean status | head", must not turn a completed command into a crash.
for (const stream of [process.stdout, process.stderr]) stream.on('error', (error: NodeJS.ErrnoException) => { if (error.code !== 'EPIPE') throw error; });

let args = process.argv.slice(2);
// At a terminal, the command without arguments starts the guide. Other callers get the command list.
if (!args.length && process.stdin.isTTY && process.stdout.isTTY) args = ['guide'];
try {
  const {args:commandArgs, help} = parseArguments(args);
  if (help) { console.log(help); process.exit(0); }
  if (args[0] === 'guide') {
    const ui = terminalUi();
    const outcome = await guide({ ui, state: stateRoot(), signal: controller.signal, now: Date.now, edit: openEditor,
      execute: async command => { const parsed=parseArguments(command); if (parsed.help) throw new Error('the guide runs commands only'); return dispatch(parsed.args, line => ui.note(line)); } });
    if (outcome.interrupted) process.exitCode = 130;
  } else {
    print(await dispatch(commandArgs));
  }
  if (controller.signal.aborted) process.exitCode = 130;
} catch (error) {
  const payload = errorPayload(error, args[0]);
  console.error(outputMode(args, process.stderr.isTTY === true) === 'text' ? renderError(payload, view(process.stderr)) : toJson(payload, 0));
  process.exitCode = controller.signal.aborted ? 130 : 1;
}
