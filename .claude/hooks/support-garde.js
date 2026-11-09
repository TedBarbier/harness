#!/usr/bin/env node
// Hook PreToolUse (Bash) propre à l'agent support : il ne peut lire un ticket d'assistance QUE
// par .claude/scripts/ticket-anonymise.js. Toute autre commande qui interroge GitLab (glab,
// curl, API) est refusée, pour que les données des clients ne quittent jamais le poste.
// Fichier identique dans Phenix/ et dans chaque dépôt.

const ANONYMISER = /^\s*node\s+"?(?:\$CLAUDE_PROJECT_DIR\/|\.\/)?\.claude[\\/]scripts[\\/]ticket-anonymise\.js"?(?:\s+(?:--liste|[\w.-]+#\d+))?\s*$/;
const REMOTE_ACCESS = /\b(glab|curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b|gitlab\.com|\/api\/v4\//i;

let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let input = {};
  try { input = JSON.parse(raw || '{}'); } catch { process.exit(0); }
  const command = ((input.tool_input || {}).command || '').trim();
  if (!command || ANONYMISER.test(command)) process.exit(0);
  if (REMOTE_ACCESS.test(command) || /ticket-anonymise\.js/.test(command)) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          "Agent support : les tickets se lisent uniquement avec « node .claude/scripts/ticket-anonymise.js " +
          "--liste » ou « … <dépôt>#<n> », seul, sans autre commande enchaînée (données des clients : RGPD).",
      },
    }));
  }
  process.exit(0);
});
