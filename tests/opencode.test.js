// Tests du plugin OpenCode : mêmes agents, skills, garde-fous et règle que sous Claude Code.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const racine = path.join(__dirname, '..');
const charge = import('../opencode/index.mjs');
const TOUS = ['harness-core', 'harness-gestion', 'harness-infra', 'harness-qualite'];
const dossier = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-')); t.after(() => fs.rmSync(d, { recursive: true })); return d; };
const ecrire = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };

// Faux OpenCode : garde les crochets et applique les transformations.
async function demarre(directory, { existants = [], options = {}, liste = (x) => ({ data: x }) } = {}) {
  const { default: plugin } = await charge;
  const a = new Map(existants.map((id) => [id, { id, mode: 'subagent', system: 'projet' }])), s = new Map(), h = {};
  const hook = (d) => ({ hook: async (n, f) => { h[`${d}.${n}`] = f; } });
  a.set('build', { id: 'build', mode: 'primary' });
  await plugin.setup({
    options, location: { directory, project: { directory } },
    agent: { list: async () => liste([...a.values()]), transform: async (f) => f({ get: (i) => a.get(i), update: (i, g) => { const x = a.get(i) || { id: i, permissions: [] }; g(x); a.set(i, x); } }) },
    skill: { transform: async (f) => f({ get: (i) => s.get(i), add: (x) => s.set(x.id, x) }) },
    tool: hook('tool'), permission: hook('permission'), session: hook('session'),
  });
  return { a, s, h };
}

test('harness-core seul par défaut, les autres selon le projet', async (t) => {
  const { pluginsActifs } = await charge;
  const d = dossier(t);
  assert.deepEqual(pluginsActifs([d], {}, d), ['harness-core']);
  ecrire(path.join(d, '.claude/settings.json'), '{"enabledPlugins":{"harness-infra@harness":true,"harness-qualite@harness":true,"autre@ailleurs":true}}');
  ecrire(path.join(d, '.claude/settings.local.json'), '{"enabledPlugins":{"harness-qualite@harness":false}}');
  assert.deepEqual(pluginsActifs([d], {}, '/absent'), ['harness-core', 'harness-infra']);
  ecrire(path.join(d, '.claude/settings.json'), 'illisible');
  assert.deepEqual(pluginsActifs([d], { plugins: ['harness-gestion', 'inconnu'] }, '/absent'), ['harness-core', 'harness-gestion']);
});

test('tous les agents et skills du dépôt sont convertis', async () => {
  const { agents, skills } = await charge;
  const nb = (quoi) => TOUS.flatMap((p) => { const d = path.join(racine, 'plugins', p, quoi); return fs.existsSync(d) ? fs.readdirSync(d) : []; }).length;
  const as = agents(TOUS, []), ss = skills(TOUS);
  assert.equal(as.length, nb('agents'));
  assert.equal(ss.length, nb('skills'));
  for (const x of as) assert.ok(x.description && x.system && !x.system.startsWith('---'), x.id);
  for (const x of ss) assert.ok(x.description && x.content && !x.content.includes('$ARGUMENTS') && fs.existsSync(x.path), x.id);
  assert.deepEqual(as.find((x) => x.id === 'relecteur').interdits, ['edit', 'webfetch', 'websearch', 'subagent']);
  assert.deepEqual(as.find((x) => x.id === 'devops').interdits, ['subagent']);
});

test('un agent du projet passe avant celui du harness', async (t) => {
  const d = dossier(t);
  ecrire(path.join(d, '.claude/agents/relecteur.md'), '---\nname: relecteur\ndescription: à moi\ntools: Read\n---\nPROJET');
  const { a } = await demarre(d, { existants: ['securite'] });
  assert.equal(a.get('relecteur').system, 'PROJET');
  assert.equal(a.get('securite').system, 'projet');
  assert.deepEqual(a.get('relecteur').permissions.map((x) => `${x.action} ${x.resource} ${x.effect}`), ['edit', 'shell', 'webfetch', 'websearch', 'subagent'].map((x) => `${x} * deny`));
  assert.equal(a.get('relecteur').model, undefined);
});

test('les secrets sont refusés pour chaque outil, le reste passe', async (t) => {
  const { h } = await demarre(dossier(t));
  const joue = (tool, input) => h['tool.execute.before']({ tool, input, id: 'x' });
  const env = '/p/.env';
  for (const [o, i] of [['read', { path: env }], ['write', { path: env, content: 'A=1' }], ['edit', { path: env, oldString: 'a', newString: 'b' }],
    ['grep', { path: env, pattern: 'x' }], ['shell', { command: 'bash -c "cat .env"' }],
    ['write', { path: '/p/s.yaml', content: 'kind: Secret\n' }],
    ['patch', { patchText: '*** Begin Patch\n*** Add File: .env\n+A=1\n*** End Patch' }],
    ['patch', { patchText: '*** Begin Patch\n*** Update File: s.yaml\n@@\n+kind: Secret\n*** End Patch' }]]) {
    await assert.rejects(async () => joue(o, i), /refusée/, `${o} ${JSON.stringify(i)}`);
  }
  for (const [o, i] of [['read', { path: '/p/a.txt' }], ['read', { path: '/p/.env.example' }], ['shell', { command: 'ls' }], ['glob', { pattern: '*' }], ['read', undefined],
    ['patch', { patchText: '*** Begin Patch\n*** Add File: a.md\n+x\n*** End Patch' }]]) await joue(o, i);
});

test('une action réelle demande l’accord, même déjà autorisée ou cachée', async (t) => {
  const { h } = await demarre(dossier(t));
  const evalue = (command, resources, effect = 'allow') => {
    h['tool.execute.before']({ tool: 'shell', input: { command }, id: 'c' });
    const e = { sessionID: undefined, action: 'shell', resources, effect, source: { id: 'c' } };
    h['permission.evaluate'](e);
    h['tool.execute.after']({ id: 'c' });
    return e;
  };
  assert.equal(evalue('git push', ['git push']).effect, 'ask');
  assert.match(evalue("bash -c 'git push'", ['opaque']).message, /git push/);
  assert.equal(evalue('git status', ['git status']).effect, 'allow');
  assert.equal(evalue('git push', ['git push'], 'deny').effect, 'deny');
});

test('la règle va aux agents principaux, pas aux sous-agents', async (t) => {
  for (const liste of [(x) => x, (x) => ({ data: x }), () => null]) {
    const { h } = await demarre(dossier(t), { liste });
    const systeme = async (agent) => { const e = { agent, system: [] }; await h['session.context'](e); return e.system.map((x) => x.text).join(''); };
    assert.match(await systeme('build'), /orchestrateur[\s\S]*Dans OpenCode/);
    if (liste([])) assert.equal(await systeme('relecteur'), '');
  }
});

test('en-têtes : listes, textes repliés, outils refusés', async () => {
  const { entete, interdits } = await charge;
  const { champs } = entete('---\nname: x\ndescription: >-\n  un\n  deux\ntools:\n  - Read\n  - Bash\n---\ncorps');
  assert.equal(champs.description, 'un deux');
  assert.deepEqual(interdits(champs), ['edit', 'webfetch', 'websearch', 'subagent']);
  assert.deepEqual(interdits({}), []);
  assert.deepEqual(interdits({ tools: '*' }), []);
  assert.deepEqual(interdits({ tools: '["Read", "Edit"]' }), ['shell', 'webfetch', 'websearch', 'subagent']);
  assert.deepEqual(interdits({ disallowedTools: 'Write, Bash(rm *)' }), ['edit', 'shell']);
  assert.equal(interdits({ tools: '' }).length, 5);
});

test('un patch est jugé sur le fichier obtenu, déplacement compris', async (t) => {
  const { refus } = await charge;
  const d = dossier(t);
  ecrire(path.join(d, 'a.txt'), 'x: 1\n');
  ecrire(path.join(d, 's.yaml'), 'kind: Secret\nsops:\n  v: 1\n');
  ecrire(path.join(d, 'k.sops.yaml'), 'a: 1\nsops:\n  v: 1\n');
  const patch = (corps) => refus('patch', { patchText: `*** Begin Patch\n${corps}\n*** End Patch` }, d);
  for (const c of ['*** Update File: a.txt\n*** Move to: .env\n@@\n-x: 1\n+x: 2', '*** Update File: a.txt\n*** Move to: b.sops.yaml\n@@\n-x: 1\n+x: 2',
    ' *** Add File: .env\n+A=1', '*** Update File: s.yaml\n@@\n kind: Secret\n-sops:\n-  v: 1\n+data: x']) assert.match(patch(c) || 'accepté', /refusée/, c);
  for (const c of ['*** Update File: a.txt\n@@\n-x: 1\n+x: 2', '*** Update File: k.sops.yaml\n@@\n-a: 1\n+a: 2', '*** Update File: a.txt\n*** Move to: b.txt', '*** Delete File: a.txt']) assert.equal(patch(c), null, c);
  // edit à chemin relatif : lu depuis le dossier de la session
  assert.equal(refus('edit', { path: 'k.sops.yaml', oldString: 'a: 1', newString: 'a: 2' }, d), null);
});

test('options : actions réelles refusées net, orchestration coupée par les réglages', async (t) => {
  const d = dossier(t);
  ecrire(path.join(d, '.claude/settings.json'), '{"env":{"HARNESS_ORCHESTRATION":"off"}}');
  const { h } = await demarre(d, { options: { actionsReelles: 'deny' } });
  const e = { action: 'shell', resources: ['git push'], effect: 'allow' };
  h['permission.evaluate'](e);
  assert.equal(e.effect, 'deny');
  assert.equal(h['session.context'], undefined);
});

test('package.json : même version que harness-core', () => {
  const v = (f) => JSON.parse(fs.readFileSync(path.join(racine, f), 'utf8')).version;
  assert.equal(v('package.json'), v('plugins/harness-core/.claude-plugin/plugin.json'));
});
