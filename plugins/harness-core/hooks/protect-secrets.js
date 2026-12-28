#!/usr/bin/env node
// Hook PreToolUse (Write|Edit|NotebookEdit|Read|Grep|Bash) : protège les secrets.
// - refuse l'écriture dans des fichiers de secrets, un état OpenTofu, un fichier SOPS non
//   chiffré ou un manifest contenant un `kind: Secret` sans bloc `sops:` ;
// - refuse la lecture d'un fichier de secrets (son contenu partirait dans le contexte du modèle) ;
// - applique les mêmes règles aux commandes Bash (redirections, tee, cp/mv, cat/less/source…).
const fs = require('fs');
const { commandes, sansOptions } = require('./analyse-commande.js');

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
  /\.tfvars(\.json)?$/i, // variables OpenTofu locales, souvent sensibles
];
const ALLOWED = [/\.(env|tfvars)\.(example|sample|template)$/i, /\.pub$/i];
// Fichiers nom.env : à ne pas afficher, mais `source nom.env` reste permis (rien n'entre dans le contexte).
const FICHIER_ENV = /[^\\/]\.env$/i;
const envNomme = (f) => FICHIER_ENV.test(f || '') && !/\.sops\.env$|(^|[\\/])(example|sample|template|versions?)\.env$/i.test(f);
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
  return estSecret(file) || envNomme(file) || TOFU_STATE.test(file || '')
    ? `Lecture refusée : ${file} contient des secrets, ils ne doivent pas entrer dans le contexte. Demande à l'utilisateur l'information utile (nom de variable, format), jamais la valeur.`
    : null;
}

// Bash : on raisonne sur les commandes réellement lancées (voir analyse-commande.js).
const LECTEURS = /^(cat|less|more|head|tail|bat|nl|tac|strings|xxd|od|hexdump|base64|source|\.|grep|egrep|rg|awk|sed|cut|sort|uniq|jq|yq|diff|cmp|paste|tee|dd)$/;
const COPIEURS = /^(cp|mv|install|ln|tar|zip|gzip|scp|rsync)$/;
// Le premier argument de ces outils est un motif ou un filtre, pas un fichier.
const A_MOTIF = /^(grep|egrep|rg|awk|sed|jq|yq)$/;
const INTERPRETES = /^(python[\d.]*|node|perl|ruby|php|deno|bun)$/;
const sensible = (f) => estSecret(f) || TOFU_STATE.test(f || '');
// Un mot peut porter le chemin après un préfixe : HEAD:.env, if=.env, @.env
const chemins = (mot) => [mot, ...mot.split(/[:=@]/)];

// Commandes dont la sortie contient des secrets déchiffrés → raison, ou null.
function sortieSecrete(mots, redirs) {
  if (redirs.some((r) => /^(>|&>)$/.test(r.op) && r.cible === '/dev/null')) return null;
  const [nom, ...args] = mots;
  const sous = sansOptions(args, ['-n', '--namespace', '--context', '--kubeconfig']);
  if (nom === 'sops' && (sous[0] === 'decrypt' || args.some((a) => /^(-d|--decrypt)$/.test(a)))) return 'sops afficherait des valeurs déchiffrées';
  if (nom === 'age' && args.some((a) => /^(-d|--decrypt)$/.test(a))) return 'age afficherait des valeurs déchiffrées';
  if (nom === 'ansible-vault' && /^(view|decrypt)$/.test(sous[0])) return 'ansible-vault afficherait des valeurs déchiffrées';
  if (nom === 'kubectl' && sous[0] === 'get' && sous.some((a) => /(^|,)secrets?(\/|,|$)/.test(a))
    && args.some((a, i) => /^(-o|--output)=?(yaml|json|jsonpath|go-template|custom-columns)/.test(a) || (/^(-o|--output)$/.test(a) && !/^(name|wide)$/.test(args[i + 1] || '')))) return 'kubectl afficherait le contenu d\'un Secret';
  if (/^(tofu|terraform)$/.test(nom)) {
    if (sous[0] === 'state' && sous[1] === 'pull') return 'l\'état OpenTofu contient des secrets';
    if (sous[0] === 'output' && (sous.includes('-json') || (sous.includes('-raw') && sous.some((a) => /pass|secret|token|key|mdp/i.test(a))))) return 'cette sortie OpenTofu peut contenir des secrets';
  }
  return null;
}

function raisonBash(cmd) {
  for (const { mots, redirs, entree } of commandes(cmd)) {
    const [nom = '', ...args] = mots;
    // Écritures : redirections, tee, destination de cp/mv/install
    const cibles = redirs.filter((r) => r.op.includes('>')).map((r) => r.cible);
    const fichiers = args.filter((a) => !a.startsWith('-'));
    if (nom === 'tee') cibles.push(...fichiers);
    if (/^(cp|mv|install)$/.test(nom) && fichiers.length > 1) cibles.push(fichiers[fichiers.length - 1]);
    for (const c of cibles) {
      if (estSecret(c)) return `Commande refusée : elle écrirait dans un fichier de secrets (${c}). Demande à l'utilisateur de le faire lui-même.`;
      if (TOFU_STATE.test(c)) return `Commande refusée : elle écrirait un état OpenTofu (${c}).`;
    }
    // Lectures
    const lu = redirs.find((r) => r.op === '<' && sensible(r.cible));
    if (lu) return raisonLecture(lu.cible);
    const sousGit = nom === 'git' ? sansOptions(args, ['-C', '-c', '--git-dir', '--work-tree'])[0] : '';
    if (LECTEURS.test(nom) || COPIEURS.test(nom) || /^(show|diff|blame|cat-file|grep|archive)$/.test(sousGit)) {
      const f = (A_MOTIF.test(nom) ? fichiers.slice(1) : fichiers).flatMap(chemins).find((x) => sensible(x) || (!/^(source|\.)$/.test(nom) && envNomme(x)));
      if (f) return raisonLecture(f);
    }
    if (INTERPRETES.test(nom)) { // code en ligne (-c, -e…) ou sur l'entrée standard ; un script appelé reste opaque
      const code = args.filter((_, i) => /^(-[a-zA-Z]*[cep]|--eval|--print)$/.test(args[i - 1] || ''));
      const textes = [...[...code, entree].join('\n').matchAll(/(["'`])(.*?)\1/g)].map((m) => m[2]); // chaînes seulement : `e.key` n'est pas un fichier
      const f = textes.find(sensible);
      if (f) return raisonLecture(f);
    }
    const s = sortieSecrete(mots, redirs);
    if (s) return `Commande refusée : ${s}, qui ne doivent pas entrer dans le contexte. Demande à l'utilisateur de la lancer lui-même.`;
  }
  return null;
}

function decider(input) {
  const ti = input.tool_input || {};
  switch (input.tool_name) {
    case 'Bash': return raisonBash(ti.command || '');
    case 'Grep': return raisonLecture(ti.path || '') || raisonLecture(ti.glob || '');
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
