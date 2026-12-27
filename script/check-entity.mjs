// Fails if any page, current script, or llms file contains a value that contradicts script/business-entity.json.
// Usage: node script/check-entity.mjs [siteDir]
import fs from 'fs'; import path from 'path';
const R = path.resolve(process.argv[2] || '.');
const E = JSON.parse(fs.readFileSync(path.join(R, 'script/business-entity.json'), 'utf8'));
const files = [];
const walk = d => { for (const e of fs.readdirSync(path.join(R, d), { withFileTypes: true })) {
  const p = d ? d + '/' + e.name : e.name;
  if (e.isDirectory()) { if (!/^(assets|images|videos|fonts|webfonts|node_modules|\.git|\.wrangler|data|script)$/.test(e.name)) walk(p); }
  else if (/\.html$|^llms(-full)?\.txt$/.test(e.name)) files.push(p); } };
walk('');
// current scripts = those reachable from the HTML entry files
const seen = new Set(), queue = [];
for (const f of files.filter(f => f.endsWith('.html')).slice(0, 400)) for (const m of fs.readFileSync(path.join(R, f), 'utf8').matchAll(/\/assets\/([A-Za-z0-9_.-]+\.js)/g)) if (!seen.has(m[1])) { seen.add(m[1]); queue.push(m[1]); }
while (queue.length) { const f = queue.pop(); const p = path.join(R, 'assets', f); if (!fs.existsSync(p)) continue;
  for (const m of fs.readFileSync(p, 'utf8').matchAll(/["'`]\.\/([A-Za-z0-9_.-]+\.js)["'`]/g)) if (!seen.has(m[1])) { seen.add(m[1]); queue.push(m[1]); } }
for (const f of seen) files.push('assets/' + f);
const bad = {};
for (const f of files) { const t = fs.readFileSync(path.join(R, f), 'utf8');
  for (const term of E.forbidden) if (t.includes(term)) (bad[term] ||= []).push(f); }
const terms = Object.keys(bad);
for (const t of terms) console.log(`FOUND "${t}" in ${bad[t].length} file(s), e.g. ${bad[t].slice(0, 3).join(', ')}`);
console.log(`${files.length} files checked, ${terms.length} forbidden value(s) found`);
process.exit(terms.length ? 1 : 0);
