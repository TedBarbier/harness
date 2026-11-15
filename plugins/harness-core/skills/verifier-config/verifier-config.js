#!/usr/bin/env node
// Contrôle de la configuration Claude Code d'un dépôt : node verifier-config.js [racine]
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || process.cwd());
const errors = [];
const ok = (m) => console.log(`  ok  ${m}`);
const ko = (m) => { errors.push(m); console.log(`  KO  ${m}`); };
const rel = (p) => path.relative(root, p) || '.';

// Caractères invisibles ou de contrôle (hors tabulation et fins de ligne)
const RANGES = [[0x0, 0x8], [0xB, 0xC], [0xE, 0x1F], [0x7F, 0x7F], [0xAD, 0xAD], [0x200B, 0x200F], [0x202A, 0x202E], [0x2060, 0x2064], [0x2066, 0x2069], [0xFEFF, 0xFEFF], [0xE0000, 0xE007F]];
const invisible = (ch) => { const c = ch.codePointAt(0); return RANGES.some(([a, b]) => c >= a && c <= b); };
function findInvisible(text) {
  const hits = [];
  String(text).split('\n').forEach((line, i) => {
    for (const ch of line) if (invisible(ch)) hits.push({ line: i + 1, code: ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') });
  });
  return hits;
}
module.exports = { findInvisible };
if (require.main !== module) return;

console.log(`Contrôle de la configuration Claude Code dans ${root}`);

// Auto-test du détecteur
const cp = (...c) => String.fromCodePoint(...c);
if ([[`a${cp(0x200B)}b`, true], [`x${cp(0x202E)}y`, true], [cp(0xE0041), true], ['é à ç « » — ✓ œ', false]]
  .some(([s, e]) => (findInvisible(s).length > 0) !== e)) ko('détecteur de caractères invisibles défaillant');

// Fichiers d'instructions
const targets = [];
const add = (p) => { if (fs.existsSync(p)) targets.push(p); };
['CLAUDE.md', 'CLAUDE.local.md', '.mcp.json', 'AGENTS.md'].forEach((f) => add(path.join(root, f)));
(function walk(dir) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(md|js|json|ya?ml|sh|py|txt)$/i.test(e.name)) targets.push(p);
  }
})(path.join(root, '.claude'));

const hits = targets.flatMap((p) => findInvisible(fs.readFileSync(p, 'utf8')).map((h) => `${rel(p)}:${h.line} (U+${h.code})`));
if (hits.length) ko(`caractères Unicode invisibles : ${hits.slice(0, 10).join(', ')}${hits.length > 10 ? '…' : ''}`);
else ok(`aucun caractère invisible dans ${targets.length} fichier(s) d'instructions`);

// JSON
for (const f of ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json']) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) continue;
  try { JSON.parse(fs.readFileSync(p, 'utf8')); ok(`${f} : JSON valide`); } catch (e) { ko(`${f} : JSON invalide (${e.message})`); }
}

// En-têtes des agents et skills du projet
const fm = (p) => {
  const m = fs.readFileSync(p, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  return Object.fromEntries(m[1].split(/\r?\n/).map((l) => l.match(/^([\w-]+):\s*(.*)$/)).filter(Boolean).map((x) => [x[1], x[2].trim()]));
};
const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
for (const e of list(path.join(root, '.claude', 'agents')).filter((e) => e.name.endsWith('.md'))) {
  const f = fm(path.join(root, '.claude', 'agents', e.name));
  if (!f || !f.name || !f.description) ko(`agent ${e.name} : name/description manquant`);
  else ok(`agent ${f.name}`);
}
for (const e of list(path.join(root, '.claude', 'skills')).filter((e) => e.isDirectory())) {
  const p = path.join(root, '.claude', 'skills', e.name, 'SKILL.md');
  if (!fs.existsSync(p)) { ko(`skill ${e.name} : SKILL.md manquant`); continue; }
  const f = fm(p);
  if (!f || !f.description) ko(`skill ${e.name} : description manquante`); else ok(`skill /${e.name}`);
}

if (errors.length) { console.log(`\n${errors.length} problème(s).`); process.exit(1); }
console.log('\nConfiguration Claude Code valide.');
