import { DEFINITION_ID } from '../domain/definition.js';
import { MAX_WINDOW_RUNS } from '../domain/pilot-limits.js';
import { RUN_ID } from '../domain/run.js';
const commands:Record<string,{usage:string;flags:string[];switches?:string[];repeat?:string[];words?:number;requireAll?:boolean}>={
  guide:{usage:'guide',flags:[]},
  info:{usage:'info',flags:[]},
  doctor:{usage:'doctor [--require prerequisites|full]',flags:['--require']},
  auth:{usage:'auth status | auth login claude|codex',flags:[],words:2},
  verifier:{usage:'verifier status|start|stop | verifier recover --confirm-stopped',flags:[],words:1,switches:['--confirm-stopped']},
  project:{usage:'project check',flags:[],words:1},
  define:{usage:'define start --idea FILE [--expect-context HEX] | define questions --definition ID | define brief --definition ID --answers FILE | define revise --definition ID --correction FILE | define accept --definition ID --revision N --digest HEX',flags:['--idea','--expect-context','--definition','--answers','--correction','--revision','--digest'],words:1},
  prepare:{usage:'prepare --request FILE [--expect-digest HEX --expect-base SHA]',flags:['--request','--expect-digest','--expect-base']},start:{usage:'start --request FILE',flags:['--request']},
  'authorize-pilot':{usage:'authorize-pilot --run ID --limits FILE | --expires-at ISO --max-model-calls N --active-minutes N --max-repairs N --max-revisions N',flags:['--run','--limits','--expires-at','--max-model-calls','--active-minutes','--max-repairs','--max-revisions']},
  'authorize-window':{usage:'authorize-window --run ID --limits FILE --max-runs N',flags:['--run','--limits','--max-runs'],requireAll:true},
  'claim-pilot':{usage:'claim-pilot --window ID --run ID',flags:['--window','--run'],requireAll:true},
  'window-status':{usage:'window-status --window ID',flags:['--window'],requireAll:true},
  'close-window':{usage:'close-window --window ID',flags:['--window'],requireAll:true},
  status:{usage:'status [--run ID]',flags:['--run']},resume:{usage:'resume --run ID',flags:['--run']},
  'review-page':{usage:'review-page --run ID [--open]',flags:['--run'],switches:['--open']},
  approve:{usage:'approve --run ID [--expect-commit SHA]',flags:['--run','--expect-commit']},publish:{usage:'publish --run ID',flags:['--run']},cancel:{usage:'cancel --run ID',flags:['--run']},
  recover:{usage:'recover --run ID --confirm-stopped',flags:['--run'],switches:['--confirm-stopped']},
  revise:{usage:'revise --run ID --scope implementation|contract',flags:['--run','--scope']},
  qualify:{usage:'qualify',flags:[]},
  configure:{usage:'configure [--control-remote URL --verifier-checkout PATH] --exclude PATH [--exclude PATH ...]',flags:['--control-remote','--verifier-checkout','--image','--exclude'],repeat:['--exclude']},
  enrol:{usage:'enrol --check | --config FILE',flags:['--config'],switches:['--check']},
  'accept-release':{usage:'accept-release --manifest FILE',flags:['--manifest']},
  'migrate-control':{usage:'migrate-control --approver LOGIN',flags:['--approver']},
  upgrade:{usage:'upgrade --source PATH',flags:['--source']},rollback:{usage:'rollback',flags:[]},
  uninstall:{usage:'uninstall --confirm',flags:[],switches:['--confirm']},
  'activate-routing':{usage:'activate-routing --project OWNER/REPO --project-path PATH [repeat pairs]',flags:['--project','--project-path'],repeat:['--project','--project-path']},
  'deactivate-routing':{usage:'deactivate-routing',flags:[]},'migrate-routing':{usage:'migrate-routing',flags:[]},'recover-routing':{usage:'recover-routing',flags:[]},
};
/** Every command except the guide accepts these switches. */
const COMMON_SWITCHES=['--json'];
const OUTPUT_NOTE='Output: text at a terminal; JSON to a pipe or a file, or with --json.';
export function commandHelp(command?:string){
  if(command){if(!commands[command])throw new Error(`unknown command: ${command}`);return `Usage: aegean ${commands[command].usage}${command==='guide'?'':' [--json]'}`;}
  return `Aegean — local build: ./scripts/dev help; installed commands:\n\nRun aegean guide at a terminal for the interactive route from the host check to the specification approval.\n\n${Object.values(commands).map(c=>'  '+c.usage).join('\n')}\n\n${OUTPUT_NOTE}\nCommands preserve separate human approval and release acceptance gates. See aegean info for the installed guide.`;
}
export function parseArguments(raw:string[]){
  const args=raw.filter(arg=>arg!=='--json');
  return {args,help:validate(raw,args)};
}
export function validateArguments(raw:string[]):string|undefined{
  return parseArguments(raw).help;
}
function validate(raw:string[],args:string[]):string|undefined{
  if(!raw.length||['help','--help','-h'].includes(raw[0]!))return commandHelp(raw[0]==='help'?raw[1]:undefined);
  if(raw[0]==='--version'){if(raw.length>2||raw.slice(1).some(arg=>!COMMON_SWITCHES.includes(arg)))throw new Error('unexpected version arguments');return;}
  const spec=commands[raw[0]!];if(!spec)throw new Error(`unknown command: ${raw[0]}`);
  if(raw.includes('--help')||raw.includes('-h'))return commandHelp(raw[0]);
  const seen=new Set<string>();let words=0;
  for(let i=1;i<raw.length;i++){
    const arg=raw[i]!;
    if(!arg.startsWith('-')){words++;continue;}
    const common=args[0]!=='guide'&&COMMON_SWITCHES.includes(arg);
    if(!spec.flags.includes(arg)&&!spec.switches?.includes(arg)&&!common)throw new Error(`unknown option ${arg}; ${commandHelp(args[0])}`);
    if(seen.has(arg)&&!spec.repeat?.includes(arg))throw new Error(`duplicate option: ${arg}`);seen.add(arg);
    if(spec.flags.includes(arg)){if(!raw[i+1]||raw[i+1]!.startsWith('--'))throw new Error(`${arg} requires a value`);i++;}
  }
  if(words>(spec.words??0))throw new Error(`unexpected arguments; ${commandHelp(args[0])}`);
  // Check the complete command before dispatch can reserve the host.
  if (spec.requireAll) {
    for (const name of spec.flags) {
      if (!seen.has(name)) throw new Error(`${name} is required`);
      const value = args[args.indexOf(name) + 1]!;
      if (name === '--run' && !RUN_ID.test(value)) throw new Error('invalid run identifier');
      if (name === '--window' && !RUN_ID.test(value)) throw new Error('--window needs the run identifier of the anchor');
      if (name === '--max-runs' && (!/^[1-9][0-9]*$/.test(value) || Number(value) > MAX_WINDOW_RUNS)) {
        throw new Error(`--max-runs needs an integer from 1 to ${MAX_WINDOW_RUNS}`);
      }
    }
  }
  if(args.includes('--limits')&&['--expires-at','--max-model-calls','--active-minutes','--max-repairs','--max-revisions'].some(f=>args.includes(f)))throw new Error('limits file cannot be combined with individual pilot flags');
  if(args[0]==='verifier'&&args.includes('--confirm-stopped')&&args[1]!=='recover')throw new Error('--confirm-stopped is only valid for verifier recover');
  if(args.includes('--expect-commit')&&!/^[a-f0-9]{40}$/.test(args[args.indexOf('--expect-commit')+1]!))throw new Error('--expect-commit needs a full 40-character commit identifier');
  if(args[0]==='prepare'&&args.includes('--expect-digest')!==args.includes('--expect-base'))throw new Error('--expect-digest and --expect-base go together');
  if(args[0]==='define'){
    const need:Record<string,string[]>={start:['--idea'],questions:['--definition'],brief:['--definition','--answers'],revise:['--definition','--correction'],accept:['--definition','--revision','--digest']};
    const subcommand=args[1];
    if(!subcommand || !Object.hasOwn(need,subcommand))throw new Error(`define needs start, questions, brief, revise or accept; ${commandHelp('define')}`);
    const required=need[subcommand]!;
    const allowed=subcommand==='start'?[...required,'--expect-context']:required;
    const given=args.filter(arg=>arg.startsWith('--'));
    if(given.some(arg=>!allowed.includes(arg))||required.some(flag=>!given.includes(flag))) {
      const usage = subcommand === 'start' ? '--idea FILE [--expect-context HEX]' : `exactly ${required.join(' ')}`;
      throw new Error(`define ${subcommand} needs ${usage}; ${commandHelp('define')}`);
    }
    // The identifier is checked before the command opens a log or reserves the host.
    if(args.includes('--definition')&&!DEFINITION_ID.test(args[args.indexOf('--definition')+1]!))throw new Error('invalid definition identifier');
  }
  return;
}
const hints:[RegExp,string][]=[
  [/^the request file changed after review$/, 'Review the current request before you prepare it.'],
  [/^the project base changed after review$/, 'Check the project revision again. Then review the saved request for that revision.'],
  [/^the stored request for the existing run differs from the reviewed request$/, 'Inspect the existing run and its saved request before you retry.'],
  [/^matching request already ended as /, 'Revise the request or choose another request for a new run.'],
  [/--run is required/,'Give the run identifier with --run ID. Run aegean status to list the runs. A run exists only after aegean prepare --request FILE.'],
  [/--request is required/,'Give the request file: aegean prepare --request FILE. Run the command in the project repository.'],
  [/(--limits|--expires-at) (is required|requires a value)/,'Give the reviewed limits file: aegean authorize-pilot --run ID --limits FILE.'],
  [/invalid run identifier|unknown run/,'Copy the complete run identifier from aegean status.'],
  [/pilot authorization (expired|with different limits)|already has a pilot authorization/,'One pilot authorisation applies to one run. Run aegean status --run ID to see the next step.'],
  [/commit or preserve current work/,'Commit the project changes, push main to origin, then run the command again.'],
  [/start from the reviewed remote main revision/,'Make the local main branch and origin/main the same revision, then run the command again.'],
  [/required context (missing|exceeds)|protected or invalid required context/,'Correct modelExecution.task.paths in aegean.json. Run aegean project check to see the files that the agents read.'],
  [/the specification changed after your review/,'Review the recorded revision again: aegean guide, or aegean review-page --run ID --open. Then approve it.'],
  [/specification head changed/,'Record the edit first: aegean resume --run ID. Then approve the recorded specification.'],
  [/committed aegean\.json must be a regular file|ENOENT.*aegean\.json/,'Run the command in the root folder of an enrolled project with a committed aegean.json file. See the enrolment procedure in the operations guide.'],
  [/prerequisite evidence (for this host|is not passing)/,'Qualify this host for this release: run aegean qualify, then aegean doctor --require prerequisites. If an observation fails again, read the operations guide; do not bypass it.'],
  [/Pilot authorization required/,'Authorise the pilot, then run aegean resume --run ID.'],
  [/Start a new idea/,'Run aegean guide and choose "Describe your idea" to start again. The usage of the ended idea stays recorded.'],
  [/qualification artifacts changed during the native probes/,'An install or upgrade changed the release during qualification. Let it finish, then run aegean qualify again.'],
];
/** Advice only; it never changes the failure or its exit code. */
export function recoveryHint(command:string|undefined,message:string):string{
  if(command==='configure')return 'Inspect host configuration in the operations guide before retrying.';
  if (command === 'authorize-window') return 'Check the anchor run and limits with aegean help authorize-window. Before a retry, inspect aegean window-status --window ID.';
  if (command === 'claim-pilot') return 'Check aegean window-status --window ID before a retry. An older request outside the window needs individual authorisation or a changed request.';
  if (command === 'close-window') return 'Check aegean window-status --window ID before a retry.';
  if (command === 'window-status') return 'Check the anchor run ID and the host. Preserve all pilot records.';
  const fallback=command==='qualify'
    ?'Qualification recorded no evidence. Make sure that the verifier runs: aegean verifier status. Then run aegean qualify again. If it fails again, read "Check the installation" in the operations guide.'
    :'Run aegean status and inspect the operations guide before retrying effects.';
  return hints.find(([pattern])=>pattern.test(message))?.[1]??fallback;
}
