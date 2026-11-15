#!/usr/bin/env node
// Hook PreToolUse (Write|Edit|NotebookEdit|Read|Bash) : protège les secrets.
// - refuse l'écriture dans des fichiers de secrets, un état OpenTofu, un fichier SOPS non
//   chiffré ou un manifest contenant un `kind: Secret` sans bloc `sops:` ;
// - refuse la lecture d'un fichier de secrets (son contenu partirait dans le contexte du modèle) ;
// - applique les mêmes règles aux commandes Bash (redirections, tee, cp/mv, cat/less/source…).
const fs = require('fs');

const SECRET_PATTERNS = [
  /(^|[\\/])\.env(\.[^\\/]*)?$/i, // .env, .env.local… (.env.example autorisé plus bas)
  /\.(key|p12|pfx|jks|keystore)$/i,
  // .pem : clé privée par défaut, sauf nom de certificat public (ca, cert, chain, bundle…)
  /^(?!.*(^|[\\/._-])(ca|cacert|cert|certs|certificate|chain|fullchain|bundle|root|intermediate|trust)[^\\/]*\.pem$).*\.pem$/i,
  /(^|[\\/])id_(rsa|ed25519|ecdsa|dsa)$/i, // clés privées SSH (les .pub sont publiques)
  /(^|[\\/])(credentials|secrets?)\.(json|ya?ml|toml)$/i,
  /\.agekey$/i, // clé privée age (SOPS)
  /(^|[\\/])age[\\/]keys\.txt$/i,
  /(^|[\\/])kubeconfig(\.ya?ml)?$/i,
  /(^|[\\/])\.kube[\\/]config$/i,
  /(^|[\\/])\.netrc$/i,
  /(^|[\\/])\.pgpass$/i,
  /\.(ovpn|wg)$/i, // configs VPN (contiennent des clés)
  /(^|[\\/])wg\d*\.conf$/i,
];
const ALLOWED = [/\.env\.(example|sample|template)$/i, /\.pub$/i];
// Fixtures de tests des politiques : Secrets en clair factices volontaires.
const PLAINTEXT_SECRET_ALLOWED = [/(^|[\\/])policies[\\/]/i, /(^|[\\/])tests?[\\/]fixtures[\\/]/i];
const TOFU_STATE = /\.tfstate(\.backup|\.\d+\.backup)?$/i;

const estSecret = (f) => !!f && !ALLOWED.some((r) => r.test(f)) && SECRET_PATTERNS.some((r) => r.test(f));

// Contenu du fichier après l'outil (Write : contenu complet ; Edit : remplacement appliqué).
function resultingContent(input) {
  if (typeof input.content === 'string') return input.content;
  if (typeof input.new_string !== 'string') return null;
  let current = '';
  try { current = fs.readFileSync(input.file_path, 'utf8'); } catch { return input.new_string; }
  const { old_string: oldStr = '', new_string: newStr, replace_all: all } = input;
  if (!oldStr) return newStr;
  return all ? current.split(oldStr).join(newStr) : current.replace(oldStr, () => newStr);
}

function hasPlaintextSecret(text) {
  return text.split(/^---\s*$/m).some((doc) => /^kind:\s*["']?Secret["']?\s*$/m.test(doc) && !/^sops:/m.test(doc));
}

function isUnencryptedSopsFile(file, content) {
  if (!/\.sops\.(ya?ml|json|env)$/i.test(file) || typeof content !== 'string') return false;
  if (/\.env$/i.test(file)) return !/^sops_/m.test(content);
  if (/\.json$/i.test(file)) return !/"sops"\s*:/.test(content);
  return !/^sops:/m.test(content);
}

// Écriture via Write/Edit/NotebookEdit → raison du refus, ou null.
function raisonEcriture(file, input) {
  if (!file || ALLOWED.some((r) => r.test(file))) return null;
  if (estSecret(file)) return `Écriture refusée dans un fichier de secrets (${file}). Demande à l'utilisateur de le modifier lui-même, ou utilise un fichier .env.example.`;
  if (TOFU_STATE.test(file)) return `Écriture refusée : ${file} est un état OpenTofu, géré par \`tofu\` lui-même (backend distant chiffré), jamais édité ni commité.`;
  const content = resultingContent(input);
  if (isUnencryptedSopsFile(file, content)) return `Écriture refusée : ${file} serait un fichier SOPS non chiffré. L'utilisateur saisit les valeurs avec \`sops ${file}\`.`;
  if (/\.ya?ml$/i.test(file) && !PLAINTEXT_SECRET_ALLOWED.some((r) => r.test(file)) && content && hasPlaintextSecret(content)) {
    return `Écriture refusée : ${file} contiendrait un Secret Kubernetes en clair (pas de bloc sops:). Créer le secret chiffré avec sops ; l'utilisateur saisit les valeurs.`;
  }
  return null;
}

function raisonLecture(file) {
  return estSecret(file) || TOFU_STATE.test(file || '')
    ? `Lecture refusée : ${file} contient des secrets, ils ne doivent pas entrer dans le contexte. Demande à l'utilisateur l'information utile (nom de variable, format), jamais la valeur.`
    : null;
}

// Bash : chemins lus ou écrits repérés dans la commande.
const LECTEURS = /^(cat|less|more|head|tail|bat|nl|tac|strings|xxd|od|base64|source|\.|grep|rg|awk|sed|cut|sort|jq|yq)$/;
function raisonBash(cmd) {
  const ligne = String(cmd);
  // Écritures : > fichier, >> fichier, tee [-a] fichier, cp/mv/install … destination
  const cibles = [];
  for (const m of ligne.matchAll(/(?:^|[^<>&0-9])>{1,2}\s*([^\s;&|<>]+)/g)) cibles.push(m[1]);
  for (const m of ligne.matchAll(/\btee\s+(?:-a\s+)?([^\s;&|]+)/g)) cibles.push(m[1]);
  for (const m of ligne.matchAll(/\b(?:cp|mv|install)\s+(?:-\S+\s+)*\S+\s+([^\s;&|]+)/g)) cibles.push(m[1]);
  for (const c of cibles.map((x) => x.replace(/^["']|["']$/g, ''))) {
    if (c === '/dev/null' || c.startsWith('/dev/fd/')) continue;
    if (estSecret(c)) return `Commande refusée : elle écrirait dans un fichier de secrets (${c}). Demande à l'utilisateur de le faire lui-même.`;
    if (TOFU_STATE.test(c)) return `Commande refusée : elle écrirait un état OpenTofu (${c}).`;
  }
  // Lectures : premier mot d'une commande simple = lecteur, et un argument = fichier de secrets
  for (const simple of ligne.split(/&&|\|\||[;|\n]/)) {
    const mots = simple.trim().split(/\s+/).map((x) => x.replace(/^["']|["']$/g, ''));
    while (mots.length && /^(sudo|env|command)$/.test(mots[0])) mots.shift();
    if (!mots.length || !LECTEURS.test(mots[0])) continue;
    const f = mots.slice(1).find((a) => !a.startsWith('-') && (estSecret(a) || TOFU_STATE.test(a)));
    if (f) return raisonLecture(f);
  }
  for (const m of ligne.matchAll(/<\s*([^\s;&|<>]+)/g)) {
    if (estSecret(m[1])) return raisonLecture(m[1]);
  }
  return null;
}

function decider(input) {
  const ti = input.tool_input || {};
  switch (input.tool_name) {
    case 'Bash': return raisonBash(ti.command || '');
    case 'Read': return raisonLecture(ti.file_path || '');
    default: return raisonEcriture(ti.file_path || ti.notebook_path || '', ti);
  }
}

module.exports = { decider, raisonBash, raisonEcriture, raisonLecture, hasPlaintextSecret, estSecret };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('end', () => {
    let input = {};
    try { input = JSON.parse(raw || '{}'); } catch { process.exit(0); }
    const raison = decider(input);
    if (raison) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: raison },
      }));
    }
    process.exit(0);
  });
}
