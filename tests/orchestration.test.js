// Tests de la règle d'orchestration chargée au démarrage de session.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const plugin = path.join(__dirname, '../plugins/harness-core');
const regle = fs.readFileSync(path.join(plugin, 'hooks/orchestration.md'), 'utf8');
const lance = (entree, env = {}) => spawnSync(process.execPath, [path.join(plugin, 'hooks/orchestration.js')],
  { input: entree, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });

test('la règle est chargée au démarrage de la session principale', () => {
  const r = lance(JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }));
  assert.equal(r.status, 0);
  const s = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(s.hookEventName, 'SessionStart');
  assert.equal(s.additionalContext, regle);
});

test('une entrée illisible ne fait pas échouer la session', () => {
  for (const e of ['', 'null', 'pas du json']) {
    const r = lance(e);
    assert.equal(r.status, 0, e);
    assert.ok(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, e);
  }
});

test('rien pour une session qui joue un agent, ni si l’orchestration est coupée', () => {
  assert.equal(lance(JSON.stringify({ agent_type: 'harness-core:relecteur' })).stdout, '');
  assert.equal(lance('{}', { HARNESS_ORCHESTRATION: 'off' }).stdout, '');
});

test('hooks.json branche la règle sur SessionStart', () => {
  const h = JSON.parse(fs.readFileSync(path.join(plugin, 'hooks/hooks.json'), 'utf8')).hooks.SessionStart;
  assert.ok(h.some((g) => !g.matcher && g.hooks.some((x) => x.command.includes('hooks/orchestration.js'))));
});

test('la règle cite tous les agents de harness-core et reste courte', () => {
  for (const f of fs.readdirSync(path.join(plugin, 'agents'))) assert.ok(regle.includes('`' + f.slice(0, -3) + '`'), f);
  assert.ok(regle.length < 2500, `${regle.length} caractères chargés à chaque session`);
});
