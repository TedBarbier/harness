#!/usr/bin/env node
// Lit un ticket d'assistance GitLab Service Desk SUR CE POSTE et n'affiche que le problème
// technique, sans les données personnelles du client. C'est la seule façon dont les agents
// lisent un ticket : Claude (donc Anthropic) ne reçoit que cette sortie anonymisée.
// Fichier identique dans Phenix/ et dans chaque dépôt.
//
//   node .claude/scripts/ticket-anonymise.js --liste            tickets Service Desk ouverts du groupe
//   node .claude/scripts/ticket-anonymise.js phenixbotv3#12      un ticket et ses échanges
//
// Retiré : e-mails, IDs / mentions / invitations / pseudos Discord, @pseudos, téléphones,
// adresses IP, identité des auteurs (remplacée par [client] ou [équipe]), adresse de réponse.
// Limite connue : un prénom ou un nom écrit librement dans le texte n'est pas détectable à coup
// sûr — la personne qui envoie la réponse au client reste vigilante.
const fs = require('fs');
const { spawnSync } = require('child_process');

const GROUP = 'groupe-exemple';
const SERVICE_DESK_AUTHOR = 'support-bot';

function anonymise(text) {
  if (!text) return '';
  return String(text)
    .replace(/<@!?\d+>/g, '[membre]')
    .replace(/<@&\d+>/g, '[rôle]')
    .replace(/<#\d+>/g, '[salon]')
    .replace(/(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[\w-]+/gi, '[invitation]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b\d{17,20}\b/g, '[id]')
    .replace(/\b[\w.]{2,32}#\d{4}\b/g, '[pseudo]')
    .replace(/(^|[\s(«"'])@[\w.]{2,32}/g, '$1[pseudo]')
    .replace(/(?:\+\d{1,3}[\s.-]?)?(?:\(?0\)?[\s.-]?)?[1-9](?:[\s.-]?\d{2}){4}\b/g, '[téléphone]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]')
    .replace(/\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}\b/gi, (m) => (/::|[a-f]/i.test(m) ? '[ip]' : m));
}

const role = (author) => ((author && author.username) === SERVICE_DESK_AUTHOR ? '[client]' : '[équipe]');
const hoursSince = (d) => Math.floor((Date.now() - new Date(d).getTime()) / 3600000);

function glab(endpoint) {
  const r = spawnSync('glab', ['api', endpoint], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (r.error || r.status !== 0) {
    console.error(`glab api a échoué (${endpoint}) : ${(r.stderr || (r.error && r.error.message) || '').trim()}`);
    process.exit(1);
  }
  return JSON.parse(r.stdout);
}

function load(ref) {
  if (process.env.PHENIX_TICKET_FIXTURE) return JSON.parse(fs.readFileSync(process.env.PHENIX_TICKET_FIXTURE, 'utf8'));
  const m = /^([\w.-]+)#(\d+)$/.exec(ref || '');
  if (!m) { console.error('Usage : ticket-anonymise.js <dépôt>#<numéro> | --liste'); process.exit(2); }
  const project = encodeURIComponent(`${GROUP}/${m[1]}`);
  return {
    issue: glab(`projects/${project}/issues/${m[2]}`),
    notes: glab(`projects/${project}/issues/${m[2]}/notes?per_page=100&sort=asc&order_by=created_at`),
  };
}

const arg = process.argv[2];

if (arg === '--liste') {
  const tickets = glab(`groups/${GROUP}/issues?state=opened&author_username=${SERVICE_DESK_AUTHOR}&per_page=100&sort=asc`);
  if (!tickets.length) { console.log('Aucun ticket Service Desk ouvert.'); process.exit(0); }
  for (const t of tickets) {
    const ref = ((t.references && t.references.full) || `#${t.iid}`).replace(`${GROUP}/`, '');
    const who = t.assignees && t.assignees.length ? 'pris en charge' : 'NON PRIS EN CHARGE';
    console.log(`${ref} | ouvert depuis ${hoursSince(t.created_at)} h | dernière activité il y a ${hoursSince(t.updated_at)} h | ${who} | ${anonymise(t.title)}`);
  }
  process.exit(0);
}

const { issue, notes } = load(arg);
const ref = ((issue.references && issue.references.full) || `#${issue.iid}`).replace(`${GROUP}/`, '');
const out = [
  `Ticket ${ref} — ${issue.state === 'opened' ? 'ouvert' : 'fermé'} depuis ${hoursSince(issue.created_at)} h — ` +
    `${issue.assignees && issue.assignees.length ? 'pris en charge' : 'non pris en charge'}`,
  `Titre : ${anonymise(issue.title)}`,
  '',
  `${role(issue.author)} :`,
  anonymise(issue.description),
];
for (const n of (notes || []).filter((x) => !x.system)) {
  out.push('', `${role(n.author)}${n.internal ? ' (note interne)' : ''} :`, anonymise(n.body));
}
console.log(out.join('\n'));
