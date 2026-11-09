#!/usr/bin/env node
// Vérifie que l'architecture Claude Code est valide. Lancé par la CI (job claude-config)
// et utilisable en local : node .claude/ci/check-config.js [racine]
// Fichier identique dans Phenix/ et dans chaque dépôt : les contrôles spécifiques
// s'activent selon ce qui existe (hook SOPS, dépôt git…).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(process.argv[2] || process.cwd());
const errors = [];
const ok = (msg) => console.log(`  ok  ${msg}`);
const fail = (msg) => { errors.push(msg); console.log(`  KO  ${msg}`); };
const rel = (p) => path.relative(root, p).replace(/\\/g, '/');

const MODELS = ['haiku', 'sonnet', 'opus', 'fable'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORTS_BY_MODEL = { haiku: ['low', 'medium', 'high'], sonnet: ['low', 'medium', 'high'] };

function checkJson(file, required) {
  if (!fs.existsSync(file)) return required ? fail(`${rel(file)} manquant`) : undefined;
  try { JSON.parse(fs.readFileSync(file, 'utf8')); ok(`${rel(file)} : JSON valide`); }
  catch (e) { fail(`${rel(file)} : JSON invalide (${e.message})`); }
}

function frontmatter(file) {
  const m = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) fields[kv[1]] = kv[2].trim();
  }
  return fields;
}

// Caractères invisibles ou de contrôle (hors tabulation et fins de ligne) : position et code.
const INVISIBLE_RANGES = [[0x0,0x8],[0xB,0xC],[0xE,0x1F],[0x7F,0x7F],[0xAD,0xAD],[0x200B,0x200F],[0x202A,0x202E],[0x2060,0x2064],[0x2066,0x2069],[0xFEFF,0xFEFF],[0xE0000,0xE007F]];
const INVISIBLE = { test: (ch) => { const c = ch.codePointAt(0); return INVISIBLE_RANGES.some(([a, b]) => c >= a && c <= b); } };
function findInvisible(text) {
  const hits = [];
  String(text).split('\n').forEach((line, i) => {
    for (const ch of line) {
      if (INVISIBLE.test(ch)) hits.push({ line: i + 1, code: ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') });
    }
  });
  return hits;
}

function listDir(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

console.log(`Contrôle de l'architecture Claude Code dans ${root}`);

// CLAUDE.md
const claudeMd = path.join(root, 'CLAUDE.md');
const claudeText = fs.existsSync(claudeMd) ? fs.readFileSync(claudeMd, 'utf8') : null;
if (claudeText === null) fail('CLAUDE.md manquant');
else if (claudeText.includes('{{')) fail('CLAUDE.md contient encore des {{…}} non remplis');
else ok('CLAUDE.md présent et rempli');

// Fichiers d'instructions des agents : aucun caractère Unicode invisible (injection indirecte
// « rules file backdoor » : jointures de largeur nulle, marqueurs bidirectionnels, bloc Tags…)
{
  const cp = (...c) => String.fromCodePoint(...c);
  const selfTest = [[`a${cp(0x200B)}b`, true], [`x${cp(0x202E)}y`, true], [cp(0xE0041), true], ['é à ç « » — ✓ œ', false]];
  if (selfTest.some(([s, expected]) => (findInvisible(s).length > 0) !== expected)) fail('détecteur de caractères invisibles défaillant');
  const targets = [];
  const addIf = (p) => { if (fs.existsSync(p)) targets.push(p); };
  addIf(claudeMd); addIf(path.join(root, '.mcp.json')); addIf(path.join(root, '.gitlab-ci.yml'));
  (function walk(dir) {
    for (const e of listDir(dir)) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(md|js|json|ya?ml|sh)$/i.test(e.name)) targets.push(p);
    }
  })(path.join(root, '.claude'));
  const hits = targets.flatMap((p) => findInvisible(fs.readFileSync(p, 'utf8')).map((h) => `${rel(p)}:${h.line} (U+${h.code})`));
  if (hits.length) fail(`caractères Unicode invisibles dans les instructions des agents : ${hits.slice(0, 10).join(', ')}`);
  else ok(`aucun caractère invisible dans ${targets.length} fichiers d'instructions`);
}

// Politique qualité (courte, stable, commune à tous les dépôts)
const policy = path.join(root, '.claude', 'politique-qualite.md');
if (!fs.existsSync(policy)) fail('.claude/politique-qualite.md manquant');
else if (claudeText !== null && !claudeText.includes('@.claude/politique-qualite.md')) fail('CLAUDE.md n\'importe pas @.claude/politique-qualite.md');
else ok('politique qualité importée par CLAUDE.md');

// Référentiel de nommage (commun à tous les dépôts)
const naming = path.join(root, '.claude', 'conventions-nommage.md');
if (!fs.existsSync(naming)) fail('.claude/conventions-nommage.md manquant');
else if (claudeText !== null && !claudeText.includes('@.claude/conventions-nommage.md')) fail('CLAUDE.md n\'importe pas @.claude/conventions-nommage.md');
else ok('référentiel de nommage importé par CLAUDE.md');
{
  const kebab = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  const bad = [];
  for (const e of listDir(path.join(root, '.claude', 'agents'))) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue;
    const base = e.name.slice(0, -3);
    const fm = frontmatter(path.join(root, '.claude', 'agents', e.name)) || {};
    if (!kebab.test(base)) bad.push(`agent ${e.name} (pas en minuscules-avec-tirets)`);
    else if (fm.name && fm.name !== base) bad.push(`agent ${e.name} (name: ${fm.name} ≠ nom du fichier)`);
  }
  for (const e of listDir(path.join(root, '.claude', 'skills'))) {
    if (e.isDirectory() && !kebab.test(e.name)) bad.push(`skill ${e.name} (pas en minuscules-avec-tirets)`);
  }
  if (bad.length) fail(`nommage : ${bad.join(', ')}`);
  else ok('nommage des agents et des skills conforme');
}

// Barème de routage des modèles (orchestration)
const routing = path.join(root, '.claude', 'routage-modeles.md');
if (!fs.existsSync(routing)) fail('.claude/routage-modeles.md manquant');
else if (claudeText !== null && !claudeText.includes('@.claude/routage-modeles.md')) fail('CLAUDE.md n\'importe pas @.claude/routage-modeles.md');
else ok('barème de routage des modèles importé par CLAUDE.md');

// Mode orchestrateur par défaut : hook SessionStart branché + modèle/effort de la session principale
const orchestratorHook = path.join(root, '.claude', 'hooks', 'orchestrateur.js');
let settings = {};
try { settings = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8')); } catch { /* signalé plus bas */ }
const sessionStart = ((settings.hooks || {}).SessionStart || []).flatMap((m) => m.hooks || []);
if (!fs.existsSync(orchestratorHook)) fail('.claude/hooks/orchestrateur.js manquant');
else if (!sessionStart.some((h) => /orchestrateur\.js/.test(h.command || ''))) fail('settings.json : hook SessionStart orchestrateur.js non branché');
else if (!MODELS.includes(settings.model) || !['low', 'medium', 'high', 'xhigh'].includes(settings.effortLevel)) fail('settings.json : model / effortLevel de la session principale absents ou invalides');
else {
  try {
    const out = JSON.parse(execFileSync(process.execPath, [orchestratorHook], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }),
    }).toString());
    const ctx = ((out.hookSpecificOutput || {}).additionalContext || '');
    if (!ctx.includes('routage-modeles.md') || !ctx.includes('/orchestrer')) fail('hook orchestrateur : contexte injecté incomplet');
    else ok(`mode orchestrateur par défaut (session principale : ${settings.model}, ${settings.effortLevel})`);
  } catch (e) { fail(`hook orchestrateur : erreur d'exécution ou sortie invalide (${e.message})`); }
}

// Suivi des tickets d'assistance (Service Desk) au démarrage : compte juste, sans aucune donnée client
const supportHook = path.join(root, '.claude', 'hooks', 'tickets-support.js');
if (!fs.existsSync(supportHook)) fail('.claude/hooks/tickets-support.js manquant');
else if (!sessionStart.some((h) => /tickets-support\.js/.test(h.command || ''))) fail('settings.json : hook SessionStart tickets-support.js non branché');
else {
  const h = 3600 * 1000;
  const now = Date.now();
  const iso = (ago) => new Date(now - ago).toISOString();
  const fixture = [
    // non vu : sans assigné depuis 30 h
    { iid: 12, web_url: 'https://gitlab.com/groupe-exemple/phenixbotv3/-/issues/12', references: { full: 'groupe-exemple/phenixbotv3#12' },
      title: 'Bot muet — jean.dupont@example.com', description: 'pseudo Discord JeanD#1234', assignees: [], created_at: iso(30 * h), updated_at: iso(30 * h) },
    // en attente : assigné, sans activité depuis 80 h
    { iid: 13, web_url: 'https://gitlab.com/groupe-exemple/phenixbotv3/-/issues/13', references: { full: 'groupe-exemple/phenixbotv3#13' },
      title: 'Facture — marie@example.com', description: '', assignees: [{ username: 'utilisateur-exemple' }], created_at: iso(100 * h), updated_at: iso(80 * h) },
    // récent et pris en charge : ne doit pas être signalé
    { iid: 14, web_url: 'https://gitlab.com/groupe-exemple/phenixbotv3/-/issues/14', references: { full: 'groupe-exemple/phenixbotv3#14' },
      title: 'Question — paul@example.com', description: '', assignees: [{ username: 'utilisateur-exemple' }], created_at: iso(2 * h), updated_at: iso(1 * h) },
  ];
  const fixtureFile = path.join(require('os').tmpdir(), `phenix-support-fixture-${process.pid}.json`);
  fs.writeFileSync(fixtureFile, JSON.stringify(fixture));
  try {
    const raw = execFileSync(process.execPath, [supportHook], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }),
      env: { ...process.env, PHENIX_SUPPORT_FIXTURE: fixtureFile },
    }).toString();
    const out = JSON.parse(raw || '{}');
    const text = `${out.systemMessage || ''}\n${(out.hookSpecificOutput || {}).additionalContext || ''}`;
    if (!text.includes('#12') || !text.includes('#13')) fail('hook tickets-support : tickets non vus / en attente non signalés');
    else if (text.includes('#14')) fail('hook tickets-support : ticket récent et pris en charge signalé à tort');
    else if (/example\.com|JeanD|Bot muet|Facture/.test(text)) fail('hook tickets-support : données du ticket (titre, e-mail, pseudo) dans la sortie — RGPD');
    else ok('hook tickets-support : tickets signalés sans données client');
  } catch (e) { fail(`hook tickets-support : erreur d'exécution ou sortie invalide (${e.message})`); }
  finally { fs.rmSync(fixtureFile, { force: true }); }
}

// Anonymisation des tickets : Claude ne voit que le problème technique, jamais les données du client
const anonymizer = path.join(root, '.claude', 'scripts', 'ticket-anonymise.js');
if (!fs.existsSync(anonymizer)) fail('.claude/scripts/ticket-anonymise.js manquant');
else {
  const ticket = {
    issue: {
      iid: 12, references: { full: 'groupe-exemple/phenixbotv3#12' }, state: 'opened', created_at: new Date().toISOString(),
      author: { username: 'support-bot' }, service_desk_reply_to: 'jean.dupont@example.com', assignees: [],
      title: 'Le bot ne répond plus — jean.dupont@example.com',
      description: [
        'Bonjour, je suis admin du serveur 112233445566778899 (invitation discord.gg/AbCdEf).',
        'Quand je tape /ban sur <@998877665544332211> ou @MarieModo, le bot répond « Missing Permissions (50013) ».',
        'Mon pseudo : JeanD#1234, mon tel 06 12 34 56 78, IP 203.0.113.42, IPv6 2001:db8::1.',
        'Écrivez-moi à jean.dupont@example.com.',
      ].join('\n'),
    },
    notes: [
      { author: { username: 'support-bot' }, system: false, internal: false, body: 'Toujours bloqué, rôle <@&123456789012345678> dans <#234567890123456789>.' },
      { author: { username: 'utilisateur-exemple' }, system: false, internal: true, body: 'Vérifier la hiérarchie des rôles.' },
    ],
  };
  const fixtureTicket = path.join(require('os').tmpdir(), `phenix-ticket-fixture-${process.pid}.json`);
  fs.writeFileSync(fixtureTicket, JSON.stringify(ticket));
  try {
    const out = execFileSync(process.execPath, [anonymizer, 'phenixbotv3#12'], {
      env: { ...process.env, PHENIX_TICKET_FIXTURE: fixtureTicket },
    }).toString();
    const leaks = ['example.com', 'jean.dupont', '112233445566778899', '998877665544332211', '123456789012345678',
      '234567890123456789', 'MarieModo', 'JeanD', '#1234', '06 12 34 56 78', '203.0.113.42', '2001:db8::1', 'AbCdEf', 'utilisateur-exemple']
      .filter((s) => out.includes(s));
    if (leaks.length) fail(`ticket-anonymise : données personnelles dans la sortie (${leaks.join(', ')})`);
    else if (!out.includes('/ban') || !out.includes('Missing Permissions (50013)') || !out.includes('hiérarchie des rôles')) {
      fail('ticket-anonymise : contenu technique perdu (commande, erreur, notes)');
    } else if (!/\[client\]/.test(out) || !/\[équipe\]/.test(out)) fail('ticket-anonymise : auteurs non remplacés par leur rôle');
    else ok('ticket-anonymise : problème technique conservé, données du client retirées');
  } catch (e) { fail(`ticket-anonymise : erreur d'exécution (${e.message})`); }
  finally { fs.rmSync(fixtureTicket, { force: true }); }
}

// Barrière de l'agent support : il ne lit les tickets QUE par le script d'anonymisation
const supportGuard = path.join(root, '.claude', 'hooks', 'support-garde.js');
const supportAgent = path.join(root, '.claude', 'agents', 'support.md');
if (!fs.existsSync(supportGuard)) fail('.claude/hooks/support-garde.js manquant');
else if (fs.existsSync(supportAgent) && !fs.readFileSync(supportAgent, 'utf8').includes('support-garde.js')) fail('agent support : hook support-garde.js non branché dans son en-tête');
else {
  const guard = (command) => execFileSync(process.execPath, [supportGuard], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
  }).toString().includes('"deny"');
  const mustDeny = ['glab issue view 12 -R groupe-exemple/phenixbotv3 --comments', 'glab api projects/x/issues/12/notes',
    'curl https://gitlab.com/api/v4/projects/1/issues', 'node .claude/scripts/ticket-anonymise.js phenixbotv3#12 && glab issue view 12'];
  const mustAllow = ['node .claude/scripts/ticket-anonymise.js --liste', 'node .claude/scripts/ticket-anonymise.js phenixbotv3#12',
    'node "$CLAUDE_PROJECT_DIR/.claude/scripts/ticket-anonymise.js" phenixbotv3#12', 'git log --oneline -5'];
  try {
    const wronglyAllowed = mustDeny.filter((c) => !guard(c));
    const wronglyDenied = mustAllow.filter((c) => guard(c));
    if (wronglyAllowed.length) fail(`support-garde : lecture brute de ticket non bloquée (${wronglyAllowed.join(' | ')})`);
    else if (wronglyDenied.length) fail(`support-garde : commande autorisée bloquée à tort (${wronglyDenied.join(' | ')})`);
    else ok('support-garde : tickets lisibles uniquement anonymisés');
  } catch (e) { fail(`support-garde : erreur d'exécution (${e.message})`); }
}

// JSON
checkJson(path.join(root, '.claude', 'settings.json'), true);
checkJson(path.join(root, '.mcp.json'), false);

// Agents : name, description, model et effort explicites et valides
const agentsDir = path.join(root, '.claude', 'agents');
const agents = listDir(agentsDir).filter((e) => e.isFile() && e.name.endsWith('.md'));
if (agents.length === 0) fail('.claude/agents/ : aucun agent');
for (const a of agents) {
  const fm = frontmatter(path.join(agentsDir, a.name));
  if (!fm || !fm.name || !fm.description) { fail(`agent ${a.name} : frontmatter name/description manquant`); continue; }
  if (!MODELS.includes(fm.model)) { fail(`agent ${fm.name} : model « ${fm.model || ''} » invalide (attendu ${MODELS.join('|')})`); continue; }
  const allowed = EFFORTS_BY_MODEL[fm.model] || EFFORTS;
  if (!allowed.includes(fm.effort)) { fail(`agent ${fm.name} : effort « ${fm.effort || ''} » invalide pour ${fm.model} (attendu ${allowed.join('|')})`); continue; }
  ok(`agent ${fm.name} (${fm.model}, ${fm.effort})`);
}

// Skills
const skillsDir = path.join(root, '.claude', 'skills');
const skills = listDir(skillsDir).filter((e) => e.isDirectory());
if (skills.length === 0) fail('.claude/skills/ : aucun skill');
for (const s of skills) {
  const f = path.join(skillsDir, s.name, 'SKILL.md');
  if (!fs.existsSync(f)) { fail(`skill ${s.name} : SKILL.md manquant`); continue; }
  const fm = frontmatter(f);
  if (!fm || !fm.description) fail(`skill ${s.name} : frontmatter description manquant`);
  else ok(`skill /${s.name}`);
}
if (!fs.existsSync(path.join(skillsDir, 'orchestrer', 'SKILL.md'))) fail('skill /orchestrer manquant');

// Versions et releases (agent versions) : s'appuie sur Renovate (mises à jour) et git-cliff (releases)
// Tolérant à l'absence du fichier (branches prises sur Prod avant fusion de la MR de l'agent
// versions) : dès que versions.md existe, l'agent et les skills sont exigés.
{
  const versionsAgent = path.join(agentsDir, 'versions.md');
  const updSkill = path.join(skillsDir, 'maj-versions', 'SKILL.md');
  const relSkill = path.join(skillsDir, 'release', 'SKILL.md');
  const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
  if (fs.existsSync(versionsAgent)) {
    if (!fs.existsSync(updSkill)) fail('agent versions présent sans skill /maj-versions');
    else if (!fs.existsSync(relSkill)) fail('agent versions présent sans skill /release');
    else if (!/renovate/i.test(read(versionsAgent)) || !/renovate/i.test(read(updSkill))) fail('agent versions / skill /maj-versions : ne s\'appuient pas sur Renovate');
    else if (!/git-cliff/i.test(read(relSkill)) || !/semver/i.test(read(relSkill))) fail('skill /release : git-cliff et SemVer attendus');
    else ok('agent versions et skills /maj-versions, /release (Renovate, git-cliff, SemVer)');
  }
}

// Agent observabilite : pint (Cloudflare) complète promtool pour les règles Prometheus
{
  const obs = path.join(agentsDir, 'observabilite.md');
  if (!fs.existsSync(obs)) fail('agent observabilite manquant');
  else if (!/\bpint\b/.test(fs.readFileSync(obs, 'utf8'))) {
    fail('agent observabilite : pint (linter de règles Prometheus) attendu');
  } else ok('agent observabilite : pint présent (linter de règles Prometheus)');
}

// Lots 2, 3 et 4 des agents : sources vérifiées ET règles qui en découlent. Un lien seul ne change
// rien au comportement de l'agent : chaque agent doit avoir une section « Références » (au moins
// deux sources : puces avec une URL https, ou un cours MGL805 cité avec son fichier entre accents
// graves) et une section « Règles tirées des références » (au moins trois puces). Une puce se lit
// en entier, continuations comprises. Tolérant à l'absence du fichier pour les agents propres à
// un dépôt ; obligatoire pour ceux présents partout.
// Le contrôle est mécanique (présence et forme) ; la justesse des règles se juge en revue.
{
  const sectionOf = (text, titleRe) => {
    const m = text.match(new RegExp(`^## ${titleRe}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
    return m ? m[1] : null;
  };
  // lot 2 : agents propres à phenixbotv3 (et ux/ui à la racine) -> tolérant à l'absence ;
  // lot 3 : agents présents partout -> un fichier supprimé ou renommé par erreur est une erreur.
  const lots = [
    ['lot 2', ['developpeur.md', 'testeur.md', 'base-de-donnees.md', 'ui.md', 'ux.md'], false],
    ['lot 3', ['chef-de-projet.md', 'support.md', 'versions.md', 'relecteur.md', 'architecte.md'], true],
    ['lot 4', ['nommage.md', 'stratege.md', 'croissance.md', 'qualite.md', 'aql-tests.md', 'aql-revues.md', 'aql-ia.md'], true],
    // documentaliste n'existe pas à la racine (espace de travail sans .git) mais dans chaque dépôt
    ['lot 4 (documentaliste)', ['documentaliste.md'], fs.existsSync(path.join(root, '.git'))],
    // devops : variantes propres à chaque dépôt ; celles de phenix-gitops et phenix-infra ont leurs
    // « Exigences précises » avec leurs références (2026-11-06), seules celles de la racine et de
    // phenixbotv3 suivent la forme « Références » + « Règles tirées des références ».
    ...((claudeText !== null && /^# phenix-(gitops|infra)\b/im.test(claudeText)) ? [] : [['lot 5 (devops)', ['devops.md'], true]]),
  ];
  for (const [label, files, required] of lots) {
    const problems = [];
    for (const f of files) {
      const p = path.join(agentsDir, f);
      if (!fs.existsSync(p)) { if (required) problems.push(`${f} : fichier manquant`); continue; }
      const text = fs.readFileSync(p, 'utf8');
      const refs = sectionOf(text, 'Références');
      const rules = sectionOf(text, 'Règles tirées des références');
      const bulletsOf = (s) => (s ? s.split(/^(?=- )/m).filter((b) => b.startsWith('- ')) : []);
      const isSource = (b) => /https:\/\//.test(b) || (/MGL805/.test(b) && /`[^`]+\.(pdf|pptx)`/.test(b));
      const urls = bulletsOf(refs).filter(isSource).length;
      const bullets = bulletsOf(rules).length;
      if (urls < 2) problems.push(`${f} : section « Références » avec moins de 2 sources (URL https, ou cours MGL805 avec son fichier entre accents graves)`);
      if (bullets < 3) problems.push(`${f} : section « Règles tirées des références » absente ou à moins de 3 puces`);
    }
    if (problems.length) fail(`agents du ${label} : ${problems.join(' ; ')}`);
    else ok(`agents du ${label} : références et règles qui en découlent présentes`);
  }
}

// phenix-gitops : politique de SLO et de budget d'erreur (docs/exploitation/slo.md), valeurs décidées par l'équipe
if (claudeText !== null && /^# phenix-gitops\b/m.test(claudeText)) {
  const sloFile = path.join(root, 'docs', 'exploitation', 'slo.md');
  if (!fs.existsSync(sloFile)) fail('docs/exploitation/slo.md manquant (SLO et politique de budget d\'erreur)');
  else {
    const slo = fs.readFileSync(sloFile, 'utf8').normalize('NFC');
    const expected = [
      ['objectif du bot à 99,5 %', /Bot Discord[^\n]*\*\*99,5\s*%\*\*/], ['objectif du dashboard à 99 %', /Dashboard[^\n]*\*\*99\s*%\*\*/],
      ['fenêtre de 4 semaines glissantes', /4 semaines glissantes/], ['budget d\'erreur', /budget d'erreur/i],
      ['politique quand le budget est épuisé', /épuisé/], ['gel des nouveautés', /\bgel\b/i],
      ['revue trimestrielle', /trimestre/i], ['alertes par taux de consommation', /taux de consommation/i],
    ];
    const missing = expected.filter(([, re]) => !re.test(slo)).map(([label]) => label);
    if (missing.length) fail(`slo.md : éléments manquants (${missing.join(', ')})`);
    else ok('slo.md : objectifs, budget d\'erreur, politique et revue trimestrielle');
  }
}

// Hook anti-secrets
const hook = path.join(root, '.claude', 'hooks', 'protect-secrets.js');
if (fs.existsSync(hook)) {
  const run = (file, content) => execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file, content } }),
  }).toString().includes('"deny"');
  try {
    if (!run('x/.env')) fail('hook protect-secrets : .env non bloqué');
    else if (run('x/src/app.js')) fail('hook protect-secrets : fichier normal bloqué à tort');
    else ok('hook protect-secrets');
  } catch (e) { fail(`hook protect-secrets : erreur d'exécution (${e.message})`); }

  // Dépôts qui manipulent des manifests : aucun Secret Kubernetes en clair (bloc sops: obligatoire)
  if (fs.readFileSync(hook, 'utf8').includes('hasPlaintextSecret')) {
    const plain = 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: x\nstringData:\n  token: abc\n';
    const encrypted = `${plain.replace('token: abc', 'token: ENC[AES256_GCM,data:xx]')}sops:\n  age: []\n`;
    const deployment = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: x\n';
    try {
      if (!run('apps/x/discord-token.yaml', plain)) fail('hook protect-secrets : Secret en clair non bloqué');
      else if (!run('apps/x/all.yaml', `${deployment}---\n${plain}`)) fail('hook protect-secrets : Secret en clair dans un multi-documents non bloqué');
      else if (run('apps/x/secret.sops.yaml', encrypted)) fail('hook protect-secrets : Secret chiffré SOPS bloqué à tort');
      else if (run('apps/x/deploy.yaml', deployment)) fail('hook protect-secrets : manifest sans Secret bloqué à tort');
      else ok('hook protect-secrets : Secret sans sops: refusé');
    } catch (e) { fail(`hook protect-secrets (sops) : erreur d'exécution (${e.message})`); }
  }

  // Dépôts d'infra : état OpenTofu et fichiers *.sops.* non chiffrés refusés
  if (fs.readFileSync(hook, 'utf8').includes('isUnencryptedSopsFile')) {
    try {
      if (!run('tofu/terraform.tfstate', '{}')) fail('hook protect-secrets : état OpenTofu (.tfstate) non bloqué');
      else if (!run('tofu/terraform.tfstate.backup', '{}')) fail('hook protect-secrets : sauvegarde d\'état OpenTofu non bloquée');
      else if (!run('ansible/group_vars/all/vault.sops.yaml', 'proxmox_token: abc\n')) fail('hook protect-secrets : fichier .sops.yaml en clair non bloqué');
      else if (run('ansible/group_vars/all/vault.sops.yaml', 'proxmox_token: ENC[AES256_GCM,data:xx]\nsops:\n  age: []\n')) fail('hook protect-secrets : fichier .sops.yaml chiffré bloqué à tort');
      else if (run('tofu/main.tf', 'resource "x" "y" {}\n')) fail('hook protect-secrets : fichier .tf bloqué à tort');
      else ok('hook protect-secrets : état OpenTofu et .sops.* en clair refusés');
    } catch (e) { fail(`hook protect-secrets (infra) : erreur d'exécution (${e.message})`); }
  }
} else {
  fail('.claude/hooks/protect-secrets.js manquant');
}

// Dépôt git : fins de ligne Unix (LF) — imposées par .gitattributes, contrôlées en CI par
// editorconfig-checker (v4.0.2, MIT, vérifié le 2026-11-07 : end_of_line, insert_final_newline,
// trim_trailing_whitespace, charset ; exceptions *.bat / *.cmd / *.ps1 dans .editorconfig).
if (fs.existsSync(path.join(root, '.git'))) {
  const gitattributes = path.join(root, '.gitattributes');
  const editorconfig = path.join(root, '.editorconfig');
  const ecConfig = path.join(root, '.editorconfig-checker.json');
  const ciFile = path.join(root, '.gitlab-ci.yml');
  if (!fs.existsSync(gitattributes) || !/^\*\s+text=auto\s+eol=lf\b/m.test(fs.readFileSync(gitattributes, 'utf8'))) {
    fail('.gitattributes manquant ou sans « * text=auto eol=lf »');
  } else ok('.gitattributes : eol=lf');
  const edText = fs.existsSync(editorconfig) ? fs.readFileSync(editorconfig, 'utf8') : '';
  if (!fs.existsSync(editorconfig)) {
    fail('.editorconfig manquant');
  } else if (!/end_of_line\s*=\s*lf/m.test(edText) || !/insert_final_newline\s*=\s*true/m.test(edText) || !/end_of_line\s*=\s*crlf/m.test(edText)) {
    fail('.editorconfig sans les règles editorconfig-checker (end_of_line lf, final newline, exceptions crlf)');
  } else ok('.editorconfig : règles editorconfig-checker');
  // Indentation : contrôlée partout sauf dans le markdown (continuations de puces à 3 espaces,
  // style voulu). L'exception vit dans .editorconfig ([*.md] indent_* = unset), pas dans une
  // désactivation globale du contrôle.
  const mdSection = (edText.match(/^\[\*\.md\]([^[]*)/m) || [])[1] || '';
  const allSection = (edText.match(/^\[\*\]([^[]*)/m) || [])[1] || '';
  if (!/^indent_style\s*=\s*space\s*$/m.test(allSection) || !/^indent_size\s*=\s*\d+\s*$/m.test(allSection)) {
    fail('.editorconfig : la section [*] doit fixer « indent_style = space » et un « indent_size » (le contrôle d\'indentation reste actif partout)');
  } else if (!/indent_style\s*=\s*unset/.test(mdSection) || !/indent_size\s*=\s*unset/.test(mdSection)) {
    fail('.editorconfig : la section [*.md] doit contenir « indent_style = unset » et « indent_size = unset » (exception ciblée du style markdown à 3 espaces)');
  } else ok('.editorconfig : indentation contrôlée, exception ciblée pour le markdown');
  // Version : le binaire compare sa chaîne de version, AVEC préfixe v (« v4.0.2 »), strictement
  // au champ « Version » du JSON (run CI du 2026-11-07 : « Binary: v4.0.2, Config 4.0.2 »).
  // Le champ doit donc suivre le tag de l'image de la CI (qu'une MR Renovate peut changer) :
  // on les compare, au lieu de coder la version en dur ici.
  const ciText = fs.existsSync(ciFile) ? fs.readFileSync(ciFile, 'utf8') : '';
  const ecJson = fs.existsSync(ecConfig) ? fs.readFileSync(ecConfig, 'utf8') : '';
  const imageTag = (ciText.match(/editorconfig-checker\/editorconfig-checker:v?(\d+\.\d+\.\d+)\b/) || [])[1];
  const jsonVersion = (ecJson.match(/"Version"\s*:\s*"([^"]*)"/) || [])[1];
  if (!ciText || !/editorconfig-checker/.test(ciText)) {
    fail('.gitlab-ci.yml sans job editorconfig-checker');
  } else if (!imageTag) {
    fail('.gitlab-ci.yml : image editorconfig-checker sans tag de version épinglé (x.y.z)');
  } else if (jsonVersion !== `v${imageTag}`) {
    fail(`.editorconfig-checker.json : « Version » vaut « ${jsonVersion} », attendu « v${imageTag} » (tag de l'image dans .gitlab-ci.yml)`);
  } else if (/"(Indentation|IndentSize)"\s*:\s*true/.test(ecJson)) {
    fail('.editorconfig-checker.json : ne désactive pas le contrôle d\'indentation pour tout le dépôt (exception markdown dans .editorconfig)');
  } else ok(`editorconfig-checker : job CI et .editorconfig-checker.json alignés sur v${imageTag}, indentation non désactivée`);
}

// phenixbotv3 : trivy (scan des images conteneurs) opéré par les agents devops et securite,
// job CI épinglé (image aquasec/trivy). Garde actif seulement dans ce dépôt (le fichier reste
// identique dans les 4 emplacements : l'en-tête de CLAUDE.md décide).
if (claudeText !== null && /^# phenixbotv3\b/im.test(claudeText)) {
  const toolFiles = ['devops.md', 'securite.md'].map((n) => path.join(agentsDir, n));
  const missing = toolFiles.filter((p) => !fs.existsSync(p) || !/\btrivy\b/.test(fs.readFileSync(p, 'utf8')));
  const ciText = fs.existsSync(path.join(root, '.gitlab-ci.yml')) ? fs.readFileSync(path.join(root, '.gitlab-ci.yml'), 'utf8') : '';
  if (missing.length) {
    fail(`agents de phenixbotv3 sans mention de trivy : ${missing.map((p) => path.basename(p)).join(', ')}`);
  } else if (!/aquasec\/trivy/.test(ciText)) {
    fail('.gitlab-ci.yml de phenixbotv3 sans job trivy');
  } else {
    // Le job scanne une image poussée par un job `build` : il doit s'exécuter APRÈS lui. Les
    // identifiants du registre passent par `trivy registry login` (liés au seul registre GitLab) ;
    // TRIVY_USERNAME / TRIVY_PASSWORD seraient tentés sur tous les registres contactés, dont
    // celui de la base de vulnérabilités (doc Trivy, « Private registries »).
    const stages = ((ciText.match(/^stages:\n((?:[ ]+- .*\n)+)/m) || [])[1] || '')
      .split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);
    const job = (ciText.match(/^trivy:\n((?:[ ].*\n|\n)+)/m) || [])[1] || '';
    const jobStage = (job.match(/^\s+stage:\s*(\S+)/m) || [])[1];
    const problems = [];
    if (!(stages.indexOf(jobStage) > stages.indexOf('build') && stages.indexOf('build') >= 0)) problems.push(`étape « ${jobStage} » à placer après « build » (l'image doit exister)`);
    if (!/trivy registry login[^\n]*--password-stdin/.test(job)) problems.push('pas de « trivy registry login --password-stdin »');
    if (/TRIVY_(USERNAME|PASSWORD)/.test(job)) problems.push('identifiants par TRIVY_USERNAME / TRIVY_PASSWORD (tentés sur tous les registres)');
    if (!/--ignore-unfixed/.test(job)) problems.push('pas de --ignore-unfixed (CVE sans correctif = échec impossible à lever)');
    if (problems.length) fail(`job trivy de phenixbotv3 : ${problems.join(' ; ')}`);
    else ok('trivy : agents devops et securite + job CI après build, registry login, --ignore-unfixed (phenixbotv3)');
  }
}

// phenix-gitops et phenix-infra : analyse statique des fichiers de configuration (manifests
// Kubernetes, OpenTofu) par `trivy config`. Le SAST gratuit de GitLab ne couvre ni Rust, ni
// OpenTofu, ni Ansible, et ne lit que quelques YAML applicatifs. `trivy config` n'accepte pas
// --no-progress (flag réservé à `trivy image`) : vérifié à l'exécution de la version épinglée.
if (claudeText !== null && /^# phenix-(gitops|infra)\b/im.test(claudeText)) {
  const ciText = fs.existsSync(path.join(root, '.gitlab-ci.yml')) ? fs.readFileSync(path.join(root, '.gitlab-ci.yml'), 'utf8') : '';
  const job = (ciText.match(/^trivy-config:\n((?:[ ].*\n|\n)+)/m) || [])[1] || '';
  const problems = [];
  if (!job) problems.push('job « trivy-config » absent de .gitlab-ci.yml');
  else {
    // Les options se cherchent dans la ligne de commande `- trivy config …`, pas dans un
    // commentaire du job (un « --exit-code 1 » commenté ne bloque rien).
    const cmd = ((job.match(/^\s+- (trivy config\b.*)$/m) || [])[1] || '').replace(/\s#.*$/, ''); // sans commentaire YAML de fin de ligne
    if (!/^\s+(name|image):\s*aquasec\/trivy:\d+\.\d+\.\d+\s*$/m.test(job)) problems.push('image aquasec/trivy sans tag de version épinglé (x.y.z)');
    if (!cmd) problems.push('pas de commande « - trivy config … » dans le script');
    if (!/--exit-code 1\b/.test(cmd)) problems.push('pas de --exit-code 1 (une mauvaise configuration ne bloquerait rien)');
    if (!/--severity HIGH,CRITICAL\b/.test(cmd)) problems.push('pas de --severity HIGH,CRITICAL');
    if (/--no-progress/.test(cmd)) problems.push('--no-progress n\'existe pas pour « trivy config » (erreur « unknown flag »)');
    if (/^\s+allow_failure:\s*(true|\n\s+exit_codes)/m.test(job)) problems.push('allow_failure neutralise le job (une mauvaise configuration ne bloquerait rien)');
    if (!/^\s+rules:\n(?:.*\n)*?\s+- exists:/m.test(job)) problems.push('pas de règle « exists » (le job doit rester inerte tant qu\'il n\'y a rien à analyser)');
  }
  if (problems.length) fail(`job trivy-config : ${problems.join(' ; ')}`);
  else ok('trivy-config : image épinglée, --exit-code 1, HIGH/CRITICAL, inerte sans fichiers (gitops / infra)');
}

// renovate.json (copie identique dans les 3 dépôts) : les versions majeures de PostgreSQL sont
// désactivées. La base de la CI doit rester celle de la production (CloudNativePG, dans
// phenix-gitops) : on ne monte pas l'une sans l'autre, et seulement avec un plan de migration.
{
  const renovateFile = path.join(root, 'renovate.json');
  if (fs.existsSync(renovateFile)) {
    let cfg = null;
    try { cfg = JSON.parse(fs.readFileSync(renovateFile, 'utf8')); } catch (e) { fail(`renovate.json : JSON invalide (${e.message})`); }
    if (cfg) {
      const rules = Array.isArray(cfg.packageRules) ? cfg.packageRules : [];
      const pg = rules.find((r) => r.enabled === false
        && [].concat(r.matchUpdateTypes || []).includes('major')
        && [].concat(r.matchPackageNames || []).some((n) => /postgres/i.test(n)));
      if (!pg) fail('renovate.json : aucune règle ne désactive les versions majeures de PostgreSQL (packageRules : enabled false, matchUpdateTypes major, matchPackageNames postgres)');
      else {
        const re = (pg.matchPackageNames || []).find((n) => /^\/.*\/$/.test(n));
        const names = ['postgres', 'ghcr.io/cloudnative-pg/postgresql'];
        const unmatched = re ? names.filter((n) => !new RegExp(re.slice(1, -1)).test(n)) : names;
        if (unmatched.length) fail(`renovate.json : la règle PostgreSQL ne couvre pas : ${unmatched.join(', ')}`);
        else ok('renovate.json : versions majeures de PostgreSQL désactivées (image postgres et CloudNativePG)');
      }
    }
  }
}

// Dépôts Phenix : docs/qualite/ existe et le plan qualité porte les 7 rubriques d'IEEE 730-2014
// (agent `qualite`), une déclaration de conformité, un registre des risques et les dossiers
// des enregistrements (audits, listes de vérification, rétrospectives).
if (claudeText !== null && /^# (phenixbotv3|phenix-gitops|phenix-infra)\b/im.test(claudeText)) {
  const q = path.join(root, 'docs', 'qualite');
  const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
  const plan = read(path.join(q, 'plan-qualite.md'));
  const risks = read(path.join(q, 'risques.md'));
  const problems = [];
  if (plan === null) problems.push('docs/qualite/plan-qualite.md manquant');
  else {
    for (let n = 1; n <= 7; n++) if (!new RegExp(`^## ${n}\\. `, 'm').test(plan)) problems.push(`rubrique « ## ${n}. » absente du plan`);
    const subs = { 4: 5, 6: 7 };
    for (const [n, count] of Object.entries(subs)) for (let k = 1; k <= count; k++) if (!new RegExp(`^### ${n}\\.${k}\\b`, 'm').test(plan)) problems.push(`sous-rubrique « ### ${n}.${k} » absente du plan`);
    if (!/^\**Conformité\s*:\s*(complète|adaptée)\b/im.test(plan.split('\n').slice(0, 20).join('\n'))) problems.push('déclaration « Conformité : complète|adaptée » absente des 20 premières lignes du plan');
    // Niveaux d'intégrité : un tableau dont les lignes portent les trois niveaux (la simple
    // mention du mot dans le texte ne suffit pas).
    for (const level of ['Élevé', 'Moyen', 'Faible']) {
      // \b ne connaît que l'ASCII : « Élevé » exige une borne Unicode.
      if (!new RegExp(`^\\|[^\\n]*(?<!\\p{L})${level}(?!\\p{L})`, 'mu').test(plan)) problems.push(`tableau des niveaux d'intégrité sans ligne « ${level} »`);
    }
  }
  if (risks === null) problems.push('docs/qualite/risques.md manquant');
  else {
    // Registre : tableau dont l'en-tête porte probabilité, impact et exposition, avec des lignes
    // de risques (une phrase qui cite ces mots ne suffit pas).
    if (!/^\|[^\n]*Probabilité[^\n]*Impact[^\n]*Exposition/im.test(risks)) problems.push('risques.md sans tableau « Probabilité | Impact | Exposition »');
    const rows = risks.split('\n').filter((l) => /^\|/.test(l) && !/^\|[\s|:-]+$/.test(l) && !/Probabilité/.test(l));
    if (rows.length < 3) problems.push(`risques.md : ${rows.length} ligne(s) de risque dans les tableaux (au moins 3 attendues)`);
  }
  for (const d of ['audits', 'listes', 'retrospectives']) {
    if (listDir(path.join(q, d)).length === 0) problems.push(`docs/qualite/${d}/ absent ou vide (un README suffit)`);
  }
  if (problems.length) fail(`docs/qualite : ${problems.join(' ; ')}`);
  else ok('docs/qualite : plan en 7 rubriques, conformité déclarée, risques, dossiers des enregistrements');
}

if (errors.length) {
  console.log(`\n${errors.length} problème(s).`);
  process.exit(1);
}
console.log('\nArchitecture Claude Code valide.');
