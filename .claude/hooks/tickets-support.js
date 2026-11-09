#!/usr/bin/env node
// Hook SessionStart : signale les tickets d'assistance (GitLab Service Desk) non pris en charge
// ou sans activité. Fichier identique dans Phenix/ et dans chaque dépôt.
//
// RGPD : seuls les numéros de ticket et leur ancienneté sortent de ce script. Jamais de titre,
// de description, d'e-mail ni de pseudo : ce texte est injecté dans le contexte du modèle.
// Silencieux si glab est absent, hors ligne ou non authentifié (ne bloque jamais le démarrage).
const fs = require('fs');
const { spawnSync } = require('child_process');

const GROUP = 'groupe-exemple';
const SERVICE_DESK_AUTHOR = 'support-bot'; // auteur des issues créées par Service Desk
const STALE_HOURS = 72; // assigné mais sans activité depuis ce délai → « en attente »

function fetchTickets() {
  if (process.env.PHENIX_SUPPORT_FIXTURE) {
    return JSON.parse(fs.readFileSync(process.env.PHENIX_SUPPORT_FIXTURE, 'utf8'));
  }
  const endpoint = `groups/${GROUP}/issues?state=opened&author_username=${SERVICE_DESK_AUTHOR}&per_page=100`;
  const r = spawnSync('glab', ['api', endpoint], {
    encoding: 'utf8', timeout: 8000, windowsHide: true,
  });
  if (r.error || r.status !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

const hoursSince = (date) => Math.floor((Date.now() - new Date(date).getTime()) / 3600000);
const ref = (t) => {
  const full = (t.references && t.references.full) || `#${t.iid}`;
  return full.replace(`${GROUP}/`, ''); // ex. « phenixbotv3#12 »
};

let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let input = {};
  try { input = JSON.parse(raw || '{}'); } catch { /* démarrage */ }
  if ((input.source || 'startup') !== 'startup') process.exit(0); // seulement à l'ouverture

  const tickets = fetchTickets();
  if (!Array.isArray(tickets) || tickets.length === 0) process.exit(0);

  const unseen = tickets
    .filter((t) => !t.assignees || t.assignees.length === 0)
    .map((t) => `${ref(t)} (${hoursSince(t.created_at)} h)`);
  const waiting = tickets
    .filter((t) => t.assignees && t.assignees.length > 0 && hoursSince(t.updated_at) >= STALE_HOURS)
    .map((t) => `${ref(t)} (${hoursSince(t.updated_at)} h sans activité)`);
  if (unseen.length === 0 && waiting.length === 0) process.exit(0);

  const lines = [];
  if (unseen.length) lines.push(`${unseen.length} ticket(s) d'assistance non pris en charge : ${unseen.join(', ')}`);
  if (waiting.length) lines.push(`${waiting.length} ticket(s) en attente : ${waiting.join(', ')}`);

  process.stdout.write(JSON.stringify({
    systemMessage: `Assistance — ${lines.join(' ; ')}. Lance /support pour les trier.`,
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext:
        `${lines.join('\n')}\nSignale-le à l'utilisateur dans ta première réponse et propose /support ` +
        "(agent support). N'ouvre pas ces tickets sans qu'il le demande.",
    },
  }));
  process.exit(0);
});
