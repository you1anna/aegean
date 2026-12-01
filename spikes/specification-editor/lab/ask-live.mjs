// Three subscription calls with made-up requests. Run only with the operator's approval: npm run ask -- claude|codex --live
import { ask } from '../ask.mjs';
const provider = process.argv[2]; if (!['claude', 'codex'].includes(provider) || !process.argv.includes('--live')) throw new Error('Give claude or codex, and --live. Each run makes three subscription calls.');
const requests = {
  gaps: '# Goal\nRead a shopping list from stdin and print each item one time, with the number of times that it occurs.\n\n# Limits\nUse Node only. Add no dependency. Keep the program in one file.\n\n# Tests of success\nThe output of a list with repeated items shows each item one time with its count.\n',
  exact: '# Goal\nRead one JSON object from stdin: {"items": array of strings}. Print one JSON line: {"ok":true,"counts":[[item,count],...]} with exactly these keys in this order, and no spaces.\n\n# Limits\nNode only, one file, no dependency. Two items are equal only if each code point is equal. Order the pairs by first occurrence. An empty array prints {"ok":true,"counts":[]}. Exit code 0.\n\n# Tests of success\nInvalid JSON, a missing or extra key, or an item that is not a string prints {"ok":false,"error":"input"} and exits with code 2. Input larger than 8192 characters prints {"ok":false,"error":"size"} and exits with code 3. Nothing is stored. Nothing else is in scope.\n',
  idea: '# Goal\nI want a command that tells me which of my notes are out of date.\n',
};
for (const [name, request] of Object.entries(requests)) {
  const started = Date.now();
  try { const r = await ask({ provider, request, live: true }); const u = r.usage ?? {}; const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    console.log(`\n=== ${provider} / ${name}: ${r.questions.length} questions, ${(r.ms / 1000).toFixed(1)} s, input ${input}, output ${u.output_tokens} (thinking ${u.output_tokens_details?.thinking_tokens ?? u.reasoning_output_tokens ?? '?'})`);
    r.questions.forEach((q, n) => console.log(`  ${n + 1}. ${q.question}\n     why: ${q.why}\n     ${q.options.map((o, i) => (i === q.recommended ? '* ' : '- ') + o).join('\n     ')}`));
  } catch (error) { console.log(`\n=== ${provider} / ${name}: FAILED after ${((Date.now() - started) / 1000).toFixed(1)} s: ${error.message.slice(0, 300)}`); }
}
