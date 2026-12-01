const root = document.getElementById('root');

const wrap = document.createElement('div'); wrap.className = 'wrap'; const pre = document.createElement('pre'); const field = document.createElement('textarea'); field.spellcheck = false; wrap.append(pre, field); root.append(wrap);
let lines = [];
const rule = /(`[^`]*`)|(\*\*[^*]+\*\*)|\b(MUST NOT|MUST|SHALL|WHEN|THEN|AND)\b/g;
function row(text) { const el = document.createElement('span'); if (/^#{1,6} /.test(text)) { el.className = 'h'; el.textContent = text + '\n'; return el; } let at = 0; for (const m of text.matchAll(rule)) { if (m.index > at) el.append(text.slice(at, m.index)); const s = document.createElement('span'); s.className = m[1] ? 'c' : 'k'; s.textContent = m[0]; el.append(s); at = m.index + m[0].length; } el.append(text.slice(at) + '\n'); return el; }
function draw(text) { const next = text.split('\n'); let a = 0, b = 0; while (a < next.length && a < lines.length && next[a] === lines[a]) a++; while (b < next.length - a && b < lines.length - a && next[next.length - 1 - b] === lines[lines.length - 1 - b]) b++; for (let i = lines.length - b - 1; i >= a; i--) pre.childNodes[i].remove(); const before = pre.childNodes[a] ?? null; for (const t of next.slice(a, next.length - b)) pre.insertBefore(row(t), before); lines = next; }
window.lab = { set: async t => { field.value = t; draw(t); }, get: () => field.value, insert: (at, t) => { field.setRangeText(t, at, at, 'end'); draw(field.value); void pre.offsetHeight; }, height: () => pre.offsetHeight };
