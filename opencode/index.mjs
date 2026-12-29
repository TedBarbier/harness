// Plugin OpenCode (V2) : agents, skills, garde-fous et orchestration du harness, lus dans plugins/.
// Rien n'est recopié : modifier plugins/ suffit pour Claude Code et pour OpenCode.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins');
const requis = createRequire(import.meta.url);
const { verdict } = requis('../plugins/harness-core/hooks/garde-commandes.js');
const { decider } = requis('../plugins/harness-core/hooks/protect-secrets.js');

const lire = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const lister = (d) => { try { return fs.readdirSync(d).sort(); } catch { return []; } };

const NOTE_REGLE = `

## Dans OpenCode

Agents : outil \`subagent\`. Skills : outil \`skill\`. Les noms sont ceux de cette règle, sans préfixe.
Tous les agents prennent le modèle de la session : ignore les consignes de modèle et d'effort
(\`haiku\`, \`sonnet\`, \`opus\`, \`fable\`), ici comme dans les skills.
`;

// En-tête YAML simple : `clé: valeur`, listes `- x` et textes repliés (`>-`, `|`) sur les lignes suivantes.
export function entete(texte) {
  const m = texte.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { champs: {}, corps: texte };
  const champs = {};
  let cle;
  for (const l of m[1].split(/\r?\n/)) {
    const c = l.match(/^([\w-]+):\s*(.*)$/);
    if (c) { cle = c[1]; champs[cle] = /^[>|][-+]?$/.test(c[2].trim()) ? '' : c[2].trim().replace(/^(["'])(.*)\1$/, '$2'); continue; }
    if (!cle || !l.trim() || l.trim().startsWith('#')) continue;
    const item = l.match(/^\s*-\s+(.*)$/);
    champs[cle] += (champs[cle] ? (item ? ', ' : ' ') : '') + (item ? item[1] : l).trim();
  }
  return { champs, corps: texte.slice(m[0].length) };
}

const REGLAGES = ['.claude/settings.json', '.claude/settings.local.json'];
const lireReglages = (d) => REGLAGES.map((f) => { try { return JSON.parse(lire(path.join(d, f)) || '{}') || {}; } catch { return {}; } });

// harness-core toujours ; les autres selon `enabledPlugins` de Claude Code (compte, puis projet, puis
// réglages locaux : le dernier l'emporte), ou l'option `plugins` de opencode.jsonc.
export function pluginsActifs(dossiers, options = {}, maison = os.homedir()) {
  const actifs = new Map([['harness-core', true]]);
  for (const n of options.plugins || []) actifs.set(n, true);
  for (const r of [maison, ...dossiers].flatMap(lireReglages)) {
    for (const [k, v] of Object.entries(r.enabledPlugins || {})) if (k.endsWith('@harness')) actifs.set(k.slice(0, -8), v !== false);
  }
  return [...actifs].filter(([n, v]) => v && fs.existsSync(path.join(RACINE, n))).map(([n]) => n);
}

// Outils Claude Code → actions OpenCode. Un outil absent de `tools`, ou cité dans `disallowedTools`, est interdit.
const ACTIONS = { edit: /^(Edit|Write|MultiEdit)$/, shell: /^Bash$/, webfetch: /^WebFetch$/, websearch: /^WebSearch$/, subagent: /^(Agent|Task)$/ };
const nomsOutils = (v) => (v || '').replace(/^\[|\]$/g, '').split(/,/).map((x) => x.trim().replace(/^["']|["']$/g, '').replace(/\(.*$/, '')).filter(Boolean);
export function interdits({ tools, disallowedTools }) {
  const permis = nomsOutils(tools), refuses = nomsOutils(disallowedTools);
  if (permis.includes('*')) tools = undefined;
  return Object.entries(ACTIONS).filter(([, re]) => refuses.some((o) => re.test(o)) || (tools !== undefined && !permis.some((o) => re.test(o)))).map(([a]) => a);
}

function lireAgents(dossier) {
  return lister(dossier).filter((f) => f.endsWith('.md')).map((f) => {
    const { champs, corps } = entete(lire(path.join(dossier, f)) || '');
    return { id: champs.name || f.slice(0, -3), description: champs.description || '', system: corps.trim(), interdits: interdits(champs) };
  });
}

// Agents du projet (.claude/agents) d'abord : ils remplacent ceux du harness qui portent le même nom.
export function agents(noms, dossiers) {
  const tous = new Map();
  for (const d of [...noms.map((n) => path.join(RACINE, n, 'agents')), ...dossiers.map((d) => path.join(d, '.claude/agents'))]) {
    for (const a of lireAgents(d)) tous.set(a.id, a);
  }
  return [...tous.values()];
}

export function skills(noms) {
  return noms.flatMap((n) => lister(path.join(RACINE, n, 'skills')).flatMap((s) => {
    const fichier = path.join(RACINE, n, 'skills', s, 'SKILL.md');
    const texte = lire(fichier);
    if (!texte) return [];
    const { champs, corps } = entete(texte);
    return [{ id: s, name: s, description: champs.description || '', path: fichier,
      content: corps.replaceAll('$ARGUMENTS', '(voir la demande de l\'utilisateur)').trim() }];
  }));
}

// Patch → [fichier, contenu obtenu], destination des déplacements comprise.
export function fichiersDuPatch(texte, dossier) {
  const res = [];
  for (const bloc of texte.split(/^(?=\s*(?:\*\*\* (?:Add|Update|Delete) File:|\+\+\+ ))/m)) {
    const m = bloc.match(/^\s*(?:\*\*\* (Add|Update|Delete) File:|\+\+\+ (?:b\/)?)\s*(.+?)\s*$/m);
    if (!m) continue;
    const source = path.resolve(dossier, m[2]);
    let contenu = m[1] === 'Add' ? '' : lire(source) || '';
    for (const h of bloc.slice(m.index + m[0].length).split(/^@@.*$/m)) {
      const lignes = h.split(/\r?\n/).filter((l) => /^[ +-]/.test(l) && !/^--- /.test(l));
      const cote = (signe) => lignes.filter((l) => l[0] === ' ' || l[0] === signe).map((l) => l.slice(1)).join('\n');
      const avant = cote('-'), apres = cote('+');
      // Contexte introuvable : on juge le fichier actuel avec les lignes ajoutées à la suite.
      contenu = avant && contenu.includes(avant) ? contenu.replace(avant, () => apres) : [contenu, apres].filter(Boolean).join('\n');
    }
    res.push([source, contenu]);
    const vers = bloc.match(/^\s*\*\*\* Move to:\s*(.+?)\s*$/m);
    if (vers) res.push([path.resolve(dossier, vers[1]), contenu]);
  }
  return res;
}

// Entrée d'un outil OpenCode → raison du refus, avec les règles de protect-secrets.
export function refus(outil, entree, dossier = process.cwd()) {
  const e = entree || {};
  const brut = e.path ?? e.filePath ?? '';
  const fichier = brut && path.resolve(dossier, brut);
  const q = (tool_name, tool_input) => decider({ tool_name, tool_input });
  switch (outil) {
    case 'shell': return q('Bash', { command: e.command });
    case 'read': return q('Read', { file_path: fichier });
    case 'grep': return q('Grep', { path: fichier, glob: e.include ?? e.glob });
    case 'write': return q('Write', { file_path: fichier, content: e.content });
    case 'edit': return q('Edit', { file_path: fichier, old_string: e.oldString, new_string: e.newString, replace_all: e.replaceAll });
    case 'patch': case 'apply_patch':
      for (const [file_path, content] of fichiersDuPatch(String(e.patchText ?? e.patch ?? ''), dossier)) {
        const raison = q('Write', { file_path, content });
        if (raison) return raison;
      }
      return null;
    default: return null;
  }
}

export const accord = (commande) => {
  const v = verdict(commande || '');
  return v && `Action réelle (${v.why}) : « ${v.commande.slice(0, 120)} ». Accord explicite requis.`;
};

export default {
  id: 'harness',
  async setup(ctx) {
    const { directory, project } = ctx.location;
    const reel = (d) => { try { return fs.realpathSync(d); } catch { return d; } };
    const dossiers = [...new Set([project?.directory, directory].filter(Boolean).map(reel))].filter((d) => d !== reel(os.homedir()));
    const noms = pluginsActifs(dossiers, ctx.options);
    const listeAgents = agents(noms, dossiers);
    const listeSkills = skills(noms);

    await ctx.agent.transform((editor) => {
      for (const a of listeAgents) {
        if (editor.get(a.id)) continue; // défini dans la configuration OpenCode : prioritaire
        editor.update(a.id, (x) => {
          x.description = a.description;
          x.mode = 'subagent';
          x.system = a.system;
          x.permissions = [...(x.permissions || []), ...a.interdits.map((action) => ({ action, resource: '*', effect: 'deny' }))];
        });
      }
    });
    await ctx.skill.transform((editor) => {
      for (const s of listeSkills) if (!editor.get(s.id)) editor.add(s);
    });

    // Garde-fous : refus avant l'outil ; accord demandé au moment du contrôle des permissions.
    // Option `actionsReelles: "deny"` : refus net, pour les sessions en mode automatique qui approuvent tout.
    const cle = (session, id) => `${session}/${id}`;
    const enAttente = new Map();
    await ctx.tool.hook('execute.before', (e) => {
      const raison = refus(e.tool, e.input, directory);
      if (raison) throw new Error(raison);
      const a = e.tool === 'shell' && accord(e.input?.command);
      if (a) enAttente.set(cle(e.sessionID, e.id), a);
    });
    await ctx.tool.hook('execute.after', (e) => { enAttente.delete(cle(e.sessionID, e.id)); });
    await ctx.permission.hook('evaluate', (e) => {
      if (e.action !== 'shell' || e.effect === 'deny') return;
      const a = enAttente.get(cle(e.sessionID, e.source?.id)) || e.resources.map(accord).find(Boolean);
      if (a) { e.effect = ctx.options?.actionsReelles === 'deny' ? 'deny' : 'ask'; e.message = a; }
    });

    // Orchestration : règle ajoutée aux agents principaux seulement.
    const regle = lire(path.join(RACINE, 'harness-core/hooks/orchestration.md'));
    const coupure = [os.homedir(), ...dossiers].flatMap(lireReglages).reduce((v, r) => r.env?.HARNESS_ORCHESTRATION ?? v, process.env.HARNESS_ORCHESTRATION);
    if (coupure === 'off' || !noms.includes('harness-core') || !regle) return;
    const modes = new Map();
    await ctx.session.hook('context', async (e) => {
      if (!modes.has(e.agent)) {
        try {
          const r = await ctx.agent.list(); // tableau ou { data } selon la version
          for (const x of Array.isArray(r) ? r : r.data) modes.set(x.id, x.mode);
        } catch { /* mode inconnu : règle ajoutée, jamais de session bloquée */ }
      }
      if (modes.get(e.agent) !== 'subagent') e.system.push({ type: 'text', text: regle + NOTE_REGLE });
    });
  },
};
