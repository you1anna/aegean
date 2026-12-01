import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, ViewPlugin, MatchDecorator, Decoration, keymap, lineNumbers, highlightSpecialChars, highlightActiveLine, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { search, searchKeymap, openSearchPanel } from '@codemirror/search';
import { setDiagnostics, lintGutter } from '@codemirror/lint';
import { syntaxHighlighting, HighlightStyle, Language, defineLanguageFacet, languageDataProp } from '@codemirror/language';
import { MergeView, unifiedMergeView } from '@codemirror/merge';
import { parser as markdown, GFM } from '@lezer/markdown';
import { tags } from '@lezer/highlight';

const nonce = document.querySelector('meta[name=csp-nonce]').content;
const $ = id => document.getElementById(id);
/** The only way that this page makes an element. Text from a document or a model becomes a text node, never markup. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, ''); else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.flat().filter(child => child != null && child !== false));
  return node;
}
const state = { key: sessionStorage.getItem('key'), providers: JSON.parse(sessionStorage.getItem('providers') ?? '["scripted"]'), step: 'documents', docs: new Map(), current: 'contract', checks: undefined, first: {}, ends: 0, request: undefined, questions: [], answers: [], provider: 'scripted', ended: false };
let view, saving, timer;

async function api(method, path, body) {
  const response = await fetch(path, { method, cache: 'no-store', headers: { ...(state.key ? { Authorization: `Bearer ${state.key}` } : {}), ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }) }, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }) });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(value.error ?? 'The request failed.'), { status: response.status, value });
  return value;
}
function report(text, alert = false) { $('saved').textContent = text; $('saved').className = alert ? 'alert' : ''; }
const clock = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const pending = () => [...state.docs.values()].some(doc => doc.dirty || doc.problem);

// Editor
const facet = defineLanguageFacet({});
const language = new Language(facet, markdown.configure([GFM, { props: [languageDataProp.add({ Document: facet })] }]), [], 'markdown');
const colours = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--blue)', fontWeight: '700' }, { tag: tags.strong, fontWeight: '700' }, { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.monospace, color: 'var(--rust)' }, { tag: [tags.processingInstruction, tags.contentSeparator], color: 'var(--soft)' }, { tag: tags.list, color: 'inherit' },
]);
const matcher = new MatchDecorator({ regexp: /\b(?:MUST NOT|MUST|SHALL NOT|SHALL|NOT COVERED)\b/g, decoration: Decoration.mark({ class: 'cm-must' }) });
const words = ViewPlugin.fromClass(class { constructor(v) { this.decorations = matcher.createDeco(v); } update(u) { this.decorations = matcher.updateDeco(u, this.decorations); } }, { decorations: plugin => plugin.decorations });
const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--ground)', color: 'var(--ink)', fontSize: '14.5px' }, '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.7', padding: '14px 0 40vh' }, '.cm-content': { maxWidth: '92ch', padding: '0 24px 0 8px', caretColor: 'var(--rust)' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--soft)', border: '0', paddingLeft: '10px' }, '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--pick) 45%, transparent)' },
  '.cm-cursor': { borderLeftColor: 'var(--rust)', borderLeftWidth: '2px' }, '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--pick)' },
  '.cm-must': { fontWeight: '700', color: 'var(--rust)' }, '.cm-specialChar': { color: 'var(--bad)', fontWeight: '700' },
  '.cm-lintRange-error, .cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--bad)', textUnderlineOffset: '3px' }, '.cm-lintRange-warning': { textDecorationColor: 'var(--rust)' },
  '.cm-lint-marker': { content: 'none', width: '9px', height: '9px', borderRadius: '50%', marginTop: '8px' }, '.cm-lint-marker-error': { backgroundColor: 'var(--bad)' }, '.cm-lint-marker-warning': { backgroundColor: 'var(--rust)' },
  '.cm-panels, .cm-tooltip': { backgroundColor: 'var(--panel)', color: 'var(--ink)', borderColor: 'var(--rule)' }, '.cm-panel.cm-search input, .cm-panel.cm-search button': { fontSize: '14px', backgroundImage: 'none', backgroundColor: 'var(--ground)', color: 'var(--ink)', border: '1px solid var(--rule)', borderRadius: '5px' },
  '.cm-chunkButtons .plain': { color: 'var(--ink)', padding: '1px 10px', fontFamily: 'system-ui, sans-serif', fontSize: '13px' },
  '.cm-changedLine': { backgroundColor: 'color-mix(in srgb, var(--pick) 70%, transparent) !important' }, '.cm-deletedChunk': { backgroundColor: 'var(--peach) !important', paddingLeft: '8px' }, '.cm-changedText': { background: 'color-mix(in srgb, var(--blue) 26%, transparent) !important' }, '.cm-deletedChunk .cm-deletedText': { background: 'color-mix(in srgb, var(--rust) 24%, transparent) !important' },
});
const compare = new Compartment();
// The library does not mark each direction and joining character, so the list is longer here.
const hidden = highlightSpecialChars({ addSpecialChars: /[\u200c\u200d\u202a-\u202c\u2060-\u2064\u2068]/ });
const base = () => [EditorView.cspNonce.of(nonce), hidden, drawSelection(), EditorView.lineWrapping, language, syntaxHighlighting(colours), words, theme];
const extensions = doc => [
  ...base(), lineNumbers(), lintGutter(), history(), highlightActiveLine(), search({ top: true }), compare.of([]),
  EditorView.contentAttributes.of({ 'aria-label': `${doc.title}, text`, spellcheck: 'true' }), EditorState.readOnly.of(Boolean(doc.readOnly)), EditorView.editable.of(!doc.readOnly),
  keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
  EditorView.updateListener.of(update => { if (!update.docChanged) return; const now = state.docs.get(state.current); now.dirty = true; report('Saving…'); clearTimeout(timer); timer = setTimeout(saveAll, 700); }),
];
const textOf = doc => (doc.id === state.current && view ? view.state : doc.state).doc.toString();

// Saves
async function saveAll() {
  clearTimeout(timer);
  if (saving) { await saving; if (![...state.docs.values()].some(d => d.dirty)) return; }
  saving = (async () => {
    for (const doc of state.docs.values()) {
      if (!doc.dirty || doc.readOnly) continue;
      const text = textOf(doc); doc.dirty = false;
      try { const result = await api('PUT', `/api/documents/${doc.id}`, { base: doc.digest, text }); doc.digest = result.digest; doc.problem = undefined; applyChecks(result.checks); }
      catch (error) {
        doc.dirty = true; doc.problem = error.message;
        if (error.value?.conflict && typeof error.value.text === 'string') { conflict(doc, error.value); break; }
        report(`Not saved: ${error.message}`, true); break;
      }
    }
  })();
  try { await saving; } finally { saving = undefined; }
  if (!pending()) report(`Saved ${clock()}`);
  refreshFinish();
}
function conflict(doc, disk) {
  report('Not saved: the file changed on disk', true);
  const mine = textOf(doc), holder = el('div', { class: 'compare' });
  const close = () => { dialog.close(); dialog.replaceChildren(); };
  const dialog = $('dialog');
  const keep = el('button', { class: 'plain', type: 'button', id: 'keep-mine', onclick: () => { doc.digest = disk.digest; doc.problem = undefined; doc.dirty = true; close(); void saveAll(); } }, 'Keep my text');
  const take = el('button', { class: 'plain', type: 'button', id: 'take-disk', onclick: () => { close(); doc.digest = disk.digest; doc.problem = undefined; doc.dirty = false; setText(doc, disk.text, false); void reload(); } }, 'Use the text on disk');
  dialog.replaceChildren(el('div', { class: 'in' }, el('h2', { id: 'dialog-title' }, `${doc.title} changed on disk`), el('p', {}, 'Another program changed this document after you opened it. Nothing was overwritten. Your text is on the left, and the text on disk is on the right.'), holder, el('div', { class: 'row' }, keep, take)));
  dialog.addEventListener('cancel', event => event.preventDefault(), { once: true });
  dialog.showModal();
  new MergeView({ parent: holder, a: { doc: mine, extensions: [...base(), EditorState.readOnly.of(true)] }, b: { doc: disk.text, extensions: [...base(), EditorState.readOnly.of(true)] }, collapseUnchanged: { margin: 2, minSize: 6 } });
}
function setText(doc, text, dirty = true) {
  if (doc.id === state.current && view) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }); if (!dirty) { clearTimeout(timer); doc.dirty = false; } }
  else { doc.state = doc.state.update({ changes: { from: 0, to: doc.state.doc.length, insert: text } }).state; doc.dirty = dirty; }
}

// Checks
function applyChecks(checks) { state.checks = checks; if (state.step === 'documents') { drawSide(); drawPanel(); drawDiagnostics(); } refreshFinish(); }
function drawDiagnostics() {
  if (!view) return;
  const doc = view.state.doc, items = [...state.checks.faults.map(f => ({ ...f, severity: 'error' })), ...state.checks.warnings.map(w => ({ ...w, severity: 'warning' }))].filter(i => i.document === state.current && i.line && i.line <= doc.lines);
  view.dispatch(setDiagnostics(view.state, items.map(item => { const line = doc.line(item.line); return { from: line.from, to: Math.max(line.to, line.from + 1 > doc.length ? line.from : line.from + 1), severity: item.severity, message: item.message }; })));
}
function refreshFinish() { const blocked = state.step !== 'documents' || !state.checks || state.checks.faults.length > 0 || pending(); $('finish').disabled = blocked; $('finish').title = blocked ? 'Finish needs saved text and no fault' : 'Return to the terminal (Command or Control with Enter)'; }
function go(document, line) {
  if (state.current !== document) select(document);
  if (line && line <= view.state.doc.lines) { const at = view.state.doc.line(line).from; view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 60 }) }); }
  view.focus();
}

// Views
const headings = doc => textOf(doc).split('\n').flatMap((text, n) => { const m = /^(#{2,4})\s+(.+)$/.exec(text); return m ? [{ level: m[1].length, text: m[2].replace(/^(Requirement|Scenario):\s*/, ''), line: n + 1 }] : []; });
const count = (list, id) => list.filter(item => item.document === id).length;
function drawSide() {
  const side = $('side'); if (!side) return;
  side.replaceChildren(...[...state.docs.values()].flatMap((doc, n) => {
    const faults = count(state.checks?.faults ?? [], doc.id), warnings = count(state.checks?.warnings ?? [], doc.id), changed = textOf(doc) !== state.first[doc.id], active = doc.id === state.current;
    const button = el('button', { class: 'doc', type: 'button', id: `doc-${doc.id}`, 'aria-current': active ? 'true' : 'false', title: `Option or Alt with ${n + 1}`, onclick: () => { select(doc.id); view.focus(); } }, el('span', { class: 'name' }, doc.title),
      changed && el('span', { class: 'dot', role: 'img', 'aria-label': 'changed' }), faults > 0 && el('span', { class: 'badge bad' }, `${faults} ${faults === 1 ? 'fault' : 'faults'}`), warnings > 0 && el('span', { class: 'badge' }, `${warnings} to read`));
    return active ? [button, el('div', { class: 'outline' }, headings(doc).map(h => el('button', { type: 'button', class: h.level > 3 ? 'deep' : '', onclick: () => go(doc.id, h.line) }, h.text)))] : [button];
  }));
}
function drawPanel() {
  const panel = $('panel'); if (!panel || !state.checks) return;
  const { faults, warnings, views, sizes } = state.checks, doc = state.docs.get(state.current);
  const list = (items, kind) => el('ul', { class: kind }, items.map(item => el('li', {}, el('button', { type: 'button', onclick: () => go(item.document, item.line) }, item.message), ' ', el('small', {}, [state.docs.get(item.document).title, item.line && `line ${item.line}`, item.stage].filter(Boolean).join(', ')))));
  const meter = (name, value) => el('div', { class: `meter${value > sizes.limit * .85 ? ' near' : ''}` }, el('span', {}, name), el('span', {}, `${Math.round(value / 1000)} of ${sizes.limit / 1000} KB`), el('i', {}, bar(value / sizes.limit)));
  const bar = share => { const b = el('b'); b.style.width = `${Math.min(100, share * 100)}%`; return b; };
  const read = { contract: () => [el('p', {}, `${views.contract.requirements.length} ${views.contract.requirements.length === 1 ? 'requirement' : 'requirements'} for the test writer:`), el('ul', {}, views.contract.requirements.map(r => el('li', {}, el('button', { type: 'button', onclick: () => go('contract', r.line) }, `${r.id ?? '–'}  ${r.name}`), ' ', el('small', {}, `${r.scenarios} ${r.scenarios === 1 ? 'scenario' : 'scenarios'}`))))],
    'allowed-paths': () => [el('p', {}, `The Builder may change ${views['allowed-paths'].allowed.length} paths:`), el('ul', {}, views['allowed-paths'].allowed.map(p => el('li', {}, p)))],
    'review-notes': () => [el('p', {}, `${views['review-notes'].openQuestions.length} open questions, ${views['review-notes'].notCovered.length} needs not covered. An answer here does not change the contract.`)] }[doc.id];
  panel.replaceChildren(el('h2', {}, 'Who reads this document'), el('p', {}, doc.readers), ...(read ? [el('h2', {}, 'What they read'), ...read()] : []),
    el('h2', {}, 'Faults'), faults.length ? list(faults, 'bad') : el('p', { class: 'clean' }, 'No fault. A later stage accepts this specification.'),
    ...(warnings.length ? [el('h2', {}, 'To read before you approve'), list(warnings, '')] : []), el('h2', {}, 'Size of the model input'), meter('Test writer', sizes.tester), meter('Builder, first call', sizes.builder));
}
function select(id) {
  const before = state.docs.get(state.current); if (view && before) before.state = view.state;
  state.current = id; const doc = state.docs.get(id);
  $('title').textContent = doc.title; $('notice').hidden = !doc.readOnly; $('notice').textContent = doc.readOnly ? `Read only. ${doc.readOnly}` : '';
  $('compare').setAttribute('aria-pressed', String(Boolean(doc.comparing)));
  if (view) view.setState(doc.state); else view = new EditorView({ parent: $('text'), state: doc.state });
  drawSide(); drawPanel(); drawDiagnostics();
}
function toggleCompare() {
  const doc = state.docs.get(state.current); doc.comparing = !doc.comparing;
  const restore = (type, action) => type === 'reject' ? el('button', { type: 'button', class: 'plain', onmousedown: action }, 'Restore this part') : el('span');
  view.dispatch({ effects: compare.reconfigure(doc.comparing ? unifiedMergeView({ original: state.first[doc.id], mergeControls: restore, gutter: true }) : []) });
  $('compare').setAttribute('aria-pressed', String(doc.comparing));
}
function drawDocuments() {
  view?.destroy(); view = undefined;
  $('main').replaceChildren(el('div', { class: 'documents' },
    el('nav', { class: 'side', id: 'side', 'aria-label': 'Documents' }),
    el('section', { class: 'edit', 'aria-label': 'Editor' }, el('div', {}, el('div', { class: 'tools' }, el('h1', { id: 'title' }), el('button', { class: 'plain', type: 'button', onclick: () => { openSearchPanel(view); } }, 'Find'), el('button', { class: 'plain', type: 'button', id: 'compare', 'aria-pressed': 'false', onclick: toggleCompare }, 'Changes'), el('button', { class: 'plain', type: 'button', id: 'restore', onclick: () => setText(state.docs.get(state.current), state.first[state.current]) }, 'Restore the first draft')), el('p', { class: 'notice', id: 'notice', hidden: true })), el('div', { class: 'text', id: 'text' })),
    el('aside', { class: 'panel', id: 'panel', 'aria-label': 'Readers and checks' })));
  select(state.current);
}
const SECTIONS = [['Goal', 'Your idea, in a sentence or two', 'What must be true when the work is done?'], ['Limits', 'Limits (optional)', 'What must not change? Which rules apply?'], ['Tests of success', 'Tests of success (optional)', 'How can a test show that it works?']];
function drawDescribe() {
  state.request ??= { Goal: 'The list must refuse an item that it already holds.', Limits: '', 'Tests of success': '' };
  const fields = SECTIONS.map(([name, label, hint]) => { const id = `field-${name.replaceAll(' ', '-')}`, area = el('textarea', { id, rows: '3' }); area.value = state.request[name]; area.addEventListener('input', () => { state.request[name] = area.value; }); return el('label', { class: 'field', for: id }, el('b', {}, label), el('span', {}, hint), area); });
  const names = { scripted: 'Sample questions', claude: 'Claude', codex: 'Codex' };
  const choice = el('fieldset', { class: 'choice', 'aria-label': 'Who asks the questions' }, state.providers.map(p => { const radio = el('input', { type: 'radio', name: 'provider', value: p, onchange: () => { state.provider = p; } }); radio.checked = p === state.provider; return el('label', {}, radio, names[p]); }));
  const button = el('button', { class: 'primary', type: 'button', id: 'ask', onclick: async () => {
    button.disabled = true; button.textContent = 'Asking…';
    try { state.questions = (await api('POST', '/api/ask', { provider: state.provider, request: requestText() })).questions; state.answers = state.questions.map(q => ({ choice: q.recommended, other: '' })); show('questions'); }
    catch (error) { report(error.message, true); button.disabled = false; button.textContent = 'Ask follow-up questions'; }
  } }, 'Ask follow-up questions');
  $('main').replaceChildren(el('div', { class: 'page' }, el('div', { class: 'sheet' }, el('h1', {}, 'What do you want to build?'), el('p', {}, 'One sentence is enough. The next step asks at most five questions about the decisions that change the result.'), fields, el('div', { class: 'row' }, choice, button, el('button', { class: 'plain', type: 'button', onclick: () => show('documents') }, 'Skip the questions')))));
}
const oneLine = text => text.replace(/\s+/g, ' ').trim().slice(0, 400);
const requestText = () => SECTIONS.filter(([name]) => state.request?.[name]?.trim()).map(([name]) => `# ${name}\n${state.request[name].trim()}\n`).join('\n');
function drawQuestions() {
  const cards = state.questions.map((q, n) => {
    const name = `q${n}`, pick = (value, label, tag) => { const radio = el('input', { type: 'radio', name, id: `${name}-${value}`, onchange: () => { state.answers[n].choice = value; } }); radio.checked = state.answers[n].choice === value; return el('label', { class: 'option' }, radio, label && el('span', {}, label, tag && el('em', {}, tag))); };
    const order = q.options.map((_, i) => i).sort((a, b) => Number(b === q.recommended) - Number(a === q.recommended));
    const other = el('input', { type: 'text', 'aria-label': 'Another answer', placeholder: 'Another answer', oninput: event => { state.answers[n].other = event.target.value; state.answers[n].choice = 'other'; document.getElementById(`${name}-other`).checked = true; } }); other.value = state.answers[n].other;
    const free = pick('other', ''); free.append(other);
    return el('fieldset', { class: 'card' }, el('legend', {}, q.question), el('p', { class: 'why' }, q.why), order.map(i => pick(i, q.options[i], i === q.recommended && 'recommended')), free, pick('scout', 'Let the Scout decide'));
  });
  $('main').replaceChildren(el('div', { class: 'page' }, el('div', { class: 'sheet' }, el('h1', {}, state.questions.length ? `${state.questions.length} ${state.questions.length === 1 ? 'question' : 'questions'} before the draft` : 'No questions'), el('p', {}, state.questions.length ? 'The recommended answers are selected. Change the ones that you disagree with, or save them all as they are.' : 'Describe the work first, or continue to the documents.'), cards,
    el('div', { class: 'row' }, el('button', { class: 'primary', type: 'button', id: 'answered', onclick: async () => {
      const answers = state.questions.map((q, n) => { const a = state.answers[n]; return { question: q.question, answer: a.choice === 'scout' ? 'The Scout decides.' : a.choice === 'other' ? a.other.trim() || 'The Scout decides.' : q.options[a.choice] }; });
      try { await api('POST', '/api/request', { text: requestText() }); await api('POST', '/api/answers', { answers: answers.map(a => ({ question: oneLine(a.question), answer: oneLine(a.answer) })) }); report('Answers saved. The prototype now shows sample documents.'); show('documents'); } catch (error) { report(error.message, true); }
    } }, 'Save the answers and continue'), el('button', { class: 'plain', type: 'button', onclick: () => show('describe') }, 'Back')))));
}
function show(step) {
  if (step !== 'documents' && view) { state.docs.get(state.current).state = view.state; view.destroy(); view = undefined; }
  state.step = step;
  for (const name of ['describe', 'questions', 'documents']) $(`step-${name}`).setAttribute('aria-current', name === step ? 'step' : 'false');
  ({ describe: drawDescribe, questions: drawQuestions, documents: drawDocuments })[step](); refreshFinish();
}
async function reload() {
  const data = await api('GET', '/api/documents'); state.first = data.first; state.ends = data.ends;
  for (const item of data.documents) {
    const doc = state.docs.get(item.id);
    if (!doc) { const made = { ...item, dirty: false }; made.state = EditorState.create({ doc: item.text, extensions: extensions(made) }); state.docs.set(item.id, made); }
    else if (!doc.dirty && doc.digest !== item.digest) { doc.digest = item.digest; setText(doc, item.text, false); report(`${doc.title} was read again from disk`); }
  }
  applyChecks(data.checks);
}
function ended(text) { state.ended = true; state.docs.clear(); view?.destroy(); view = undefined; sessionStorage.clear(); document.querySelectorAll('.bar button').forEach(b => { b.disabled = true; }); report(''); $('left').textContent = ''; $('main').replaceChildren(el('div', { class: 'sheet' }, el('h1', {}, text), el('p', {}, 'You can close this page. Your saved text stays on disk.'))); }
async function finish() { if ($('finish').disabled) return; await saveAll(); if (pending()) return; try { await api('POST', '/api/finish', { digests: Object.fromEntries([...state.docs.values()].map(d => [d.id, d.digest])) }); ended('Return to the terminal to approve.'); } catch (error) { if (error.value?.checks) applyChecks(error.value.checks); report(error.message, true); } }

// Start
for (const name of ['describe', 'questions', 'documents']) $(`step-${name}`).addEventListener('click', () => show(name));
$('finish').addEventListener('click', finish);
$('stop').addEventListener('click', async () => { if ([...state.docs.values()].some(d => d.dirty)) await saveAll(); await api('POST', '/api/stop').catch(() => undefined); ended('The session stopped.'); });
window.addEventListener('beforeunload', event => { if (!state.ended && pending()) event.preventDefault(); });
window.addEventListener('focus', () => { if (state.key && !state.ended && state.step === 'documents' && !saving) void reload().catch(() => undefined); });
window.addEventListener('keydown', event => {
  if (event.altKey && /^Digit[1-6]$/.test(event.code) && state.step === 'documents') { event.preventDefault(); select([...state.docs.keys()][Number(event.code.slice(5)) - 1]); view.focus(); }
  if (event.key === 'F8' && state.step === 'documents') { event.preventDefault(); const next = state.checks?.faults.concat(state.checks.warnings).find(i => i.line); if (next) go(next.document, next.line); }
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); void finish(); }
});
setInterval(() => { if (state.ended || !state.ends) return; const minutes = Math.max(0, Math.floor((state.ends - Date.now()) / 60_000)); $('left').textContent = minutes >= 60 ? `${Math.floor(minutes / 60)} h left` : `${minutes} min left`; $('left').className = minutes < 15 ? 'alert' : ''; }, 1000);
try {
  const code = location.hash.slice(1);
  if (code) { window.history.replaceState(null, '', '/'); const opened = await api('POST', '/api/open', { code }); state.key = opened.key; state.providers = opened.providers; sessionStorage.setItem('key', opened.key); sessionStorage.setItem('providers', JSON.stringify(opened.providers)); }
  await reload(); report('All changes are saved'); show('documents');
} catch (error) { $('main').replaceChildren(el('div', { class: 'sheet' }, el('h1', {}, 'This page is not connected'), el('p', {}, error.message))); document.querySelectorAll('.bar button').forEach(button => { button.disabled = true; }); }
window.spike = { state, text: () => view?.state.doc.toString(), insert: (at, text) => view.dispatch({ changes: { from: at, insert: text } }), lines: () => view.state.doc.lines, focusAt: at => { view.focus(); view.dispatch({ selection: { anchor: at }, scrollIntoView: true }); } };
