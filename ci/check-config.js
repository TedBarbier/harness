#!/usr/bin/env node
// Contrôle du dépôt harness (marketplace de plugins) : node ci/check-config.js
// Complète `claude plugin validate` par les règles propres au harness.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const errors = [];
const ok = (m) => console.log(`  ok  ${m}`);
const ko = (m) => { errors.push(m); console.log(`  KO  ${m}`); };
const rel = (p) => path.relative(root, p).replace(/\\/g, '/');
const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const { findInvisible } = require(path.join(root, 'plugins/harness-core/skills/verifier-config/verifier-config.js'));

const MODELS = ['haiku', 'sonnet', 'opus', 'fable', 'inherit'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORTS_BY_MODEL = { haiku: ['low', 'medium', 'high'], sonnet: ['low', 'medium', 'high'] };
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function frontmatter(file) {
  const m = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  return Object.fromEntries(m[1].split(/\r?\n/).map((l) => l.match(/^([\w-]+):\s*(.*)$/)).filter(Boolean).map((x) => [x[1], x[2].trim()]));
}

console.log(`Contrôle du harness dans ${root}`);

// Marketplace ↔ plugins
const market = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/marketplace.json'), 'utf8'));
const pluginDirs = list(path.join(root, 'plugins')).filter((e) => e.isDirectory()).map((e) => e.name);
for (const p of market.plugins) {
  if (!pluginDirs.includes(path.basename(p.source))) ko(`marketplace : ${p.name} pointe vers ${p.source} absent`);
}
for (const d of pluginDirs) {
  if (!market.plugins.some((p) => path.basename(p.source) === d)) ko(`plugins/${d} absent de marketplace.json`);
  const pj = JSON.parse(fs.readFileSync(path.join(root, 'plugins', d, '.claude-plugin/plugin.json'), 'utf8'));
  if (pj.name !== d) ko(`plugins/${d} : plugin.json name « ${pj.name} » ≠ dossier`);
}
ok(`${pluginDirs.length} plugins déclarés dans la marketplace`);

// Agents et skills de tous les plugins
const agents = [];
const skills = [];
for (const d of pluginDirs) {
  for (const e of list(path.join(root, 'plugins', d, 'agents')).filter((e) => e.name.endsWith('.md'))) {
    const f = path.join(root, 'plugins', d, 'agents', e.name);
    const fm = frontmatter(f) || {};
    const base = e.name.slice(0, -3);
    agents.push(base);
    if (!KEBAB.test(base) || fm.name !== base) { ko(`${rel(f)} : nom non conforme (name: ${fm.name})`); continue; }
    if (!fm.description) { ko(`${rel(f)} : description manquante`); continue; }
    if (!MODELS.includes(fm.model)) { ko(`${rel(f)} : model « ${fm.model || ''} » invalide`); continue; }
    const allowed = EFFORTS_BY_MODEL[fm.model] || EFFORTS;
    if (fm.effort && !allowed.includes(fm.effort)) { ko(`${rel(f)} : effort « ${fm.effort} » invalide pour ${fm.model}`); continue; }
  }
  for (const e of list(path.join(root, 'plugins', d, 'skills')).filter((e) => e.isDirectory())) {
    const f = path.join(root, 'plugins', d, 'skills', e.name, 'SKILL.md');
    skills.push(e.name);
    if (!KEBAB.test(e.name)) ko(`skill ${e.name} : pas en minuscules-avec-tirets`);
    if (!fs.existsSync(f) || !(frontmatter(f) || {}).description) ko(`skill ${e.name} : SKILL.md ou description manquant`);
  }
}
ok(`${agents.length} agents, ${skills.length} skills`);

// Barème : chaque agent y figure, et le barème ne cite que des agents existants
const routing = fs.readFileSync(path.join(root, 'plugins/harness-core/skills/orchestrer/routage-modeles.md'), 'utf8');
const absents = agents.filter((a) => !routing.includes('`' + a + '`'));
if (absents.length) ko(`routage-modeles.md : agents absents du barème : ${absents.join(', ')}`);
const section = (routing.split('## Valeurs par défaut des agents')[1] || '').split('\n## ')[0];
const fantomes = [...section.matchAll(/^\|\s*`([a-z-]+)`/gm)].map((m) => m[1]).filter((a) => !agents.includes(a));
if (fantomes.length) ko(`routage-modeles.md : agents inexistants dans le barème : ${fantomes.join(', ')}`);
if (!absents.length && !fantomes.length) ok('barème de routage aligné sur les agents');

// Références `/skill` dans les textes : chaque skill cité existe
// Chemins HTTP courants (pas des skills) + commandes intégrées de Claude Code
const BUILTIN = ['metrics', 'healthz', 'readyz', 'livez', 'model', 'effort', 'config', 'plugin', 'clear', 'compact', 'agents', 'hooks', 'memory', 'help'];
const textes = [];
(function walk(dir) {
  for (const e of list(dir)) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walk(p); }
    else if (/\.(md|js|json)$/.test(e.name)) textes.push(p);
  }
})(root);
const orphelins = new Set();
for (const p of textes.filter((p) => p.endsWith('.md') && p.includes(`${path.sep}plugins${path.sep}`))) {
  for (const m of fs.readFileSync(p, 'utf8').matchAll(/`\/([a-z][a-z-]+)`/g)) {
    if (!skills.includes(m[1]) && !BUILTIN.includes(m[1])) orphelins.add(`/${m[1]} (${rel(p)})`);
  }
}
if (orphelins.size) ko(`skills cités mais inexistants : ${[...orphelins].join(', ')}`);
else ok('toutes les références /skill pointent vers un skill existant');

// Caractères invisibles (injection par fichiers d'instructions)
const hits = textes.flatMap((p) => findInvisible(fs.readFileSync(p, 'utf8')).map((h) => `${rel(p)}:${h.line} (U+${h.code})`));
if (hits.length) ko(`caractères Unicode invisibles : ${hits.slice(0, 10).join(', ')}`);
else ok(`aucun caractère invisible dans ${textes.length} fichiers`);

// Hooks : scripts référencés présents, et tests verts
for (const d of pluginDirs) {
  const hj = path.join(root, 'plugins', d, 'hooks', 'hooks.json');
  if (!fs.existsSync(hj)) continue;
  const cfg = JSON.parse(fs.readFileSync(hj, 'utf8'));
  for (const g of Object.values(cfg.hooks || {}).flat()) {
    for (const h of g.hooks || []) {
      const m = String(h.command || '').match(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+\.js)/);
      if (m && !fs.existsSync(path.join(root, 'plugins', d, m[1]))) ko(`${rel(hj)} : ${m[1]} absent`);
    }
  }
}
try {
  execFileSync(process.execPath, ['--test', ...list(path.join(root, 'tests')).filter((e) => e.name.endsWith('.test.js')).map((e) => path.join(root, 'tests', e.name))], { stdio: 'pipe' });
  ok('tests des hooks verts');
} catch (e) {
  ko('tests des hooks en échec (node --test tests/)');
}

if (errors.length) { console.log(`\n${errors.length} problème(s).`); process.exit(1); }
console.log('\nHarness valide.');
