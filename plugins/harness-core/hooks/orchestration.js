#!/usr/bin/env node
// SessionStart : charge la règle d'orchestration (orchestration.md) dans la session principale.
// Rien si HARNESS_ORCHESTRATION=off, ni si la session joue elle-même un agent (claude --agent x).
const fs = require('fs');
const path = require('path');

let entree = {};
try { entree = JSON.parse(fs.readFileSync(0, 'utf8') || '{}') || {}; } catch { /* entrée illisible : règle chargée quand même */ }

if (process.env.HARNESS_ORCHESTRATION !== 'off' && !entree.agent_type) {
  const additionalContext = fs.readFileSync(path.join(__dirname, 'orchestration.md'), 'utf8');
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
}
