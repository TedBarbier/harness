// Analyse d'une ligne Bash, commune aux deux hooks : rend la liste des commandes réellement lancées,
// y compris dans `bash -c`, `$(…)`, `xargs`, `sudo -u x`… Le texte cité et les commentaires sont ignorés.
// Ce n'est pas un interpréteur complet : une variable, un alias ou un script appelé restent opaques.
const PROFONDEUR_MAX = 6;
const SHELLS = /^(ba|z|da|k)?sh$/;
const MOTS_CLES = /^(if|then|elif|else|fi|while|until|do|done|time|!|\{|\})$/;

// Préfixes qui lancent une autre commande → options qui prennent une valeur.
const PREFIXES = {
  sudo: ['-u', '-g', '-h', '-p', '-C', '-T', '-D', '-r', '-t', '--user', '--group', '--chdir'], doas: ['-u', '-C'],
  env: ['-u', '-C', '-S', '--unset', '--chdir'], command: [], builtin: [], exec: ['-a'], nohup: [], setsid: [],
  time: ['-f', '-o'], nice: ['-n'], ionice: ['-c', '-n'], stdbuf: ['-i', '-o', '-e'], timeout: ['-k', '-s', '--signal', '--kill-after'],
  xargs: ['-I', '-n', '-P', '-L', '-d', '-a', '-s', '-E', '--max-args', '--max-procs', '--delimiter'],
};

// Fin d'une substitution `$(…)` : index de la parenthèse fermante.
function finParenthese(s, i) {
  let n = 1, q = '';
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && q !== "'") i++;
    else if (q) { if (c === q) q = ''; }
    else if (c === '"' || c === "'") q = c;
    else if (c === '(') n++;
    else if (c === ')' && --n === 0) return i;
  }
  return s.length;
}

// Substitutions d'un texte où les commandes sont évaluées (guillemets doubles, heredoc non cité).
function substitutions(s) {
  const r = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '$' && s[i + 1] === '(') { const f = finParenthese(s, i + 2); r.push(s.slice(i + 2, f)); i = f; }
    else if (s[i] === '`') { const f = s.indexOf('`', i + 1); if (f < 0) break; r.push(s.slice(i + 1, f)); i = f; }
  }
  return r;
}

// Découpe en commandes simples : { mots, redirs: [{ op, cible }], entree }.
function decouper(source) {
  const s = String(source).replace(/\\\r?\n/g, '');
  const commandes = [], subs = [], heredocs = [];
  let cmd = { mots: [], redirs: [], entree: '' }, mot = null, redir = null;
  const finMot = () => {
    if (mot === null) return;
    if (redir === '<<' || redir === '<<-') heredocs.push({ cmd, fin: mot.texte, cite: mot.cite, tab: redir === '<<-' });
    else if (redir === '<<<') cmd.entree += mot.texte;
    else if (redir) cmd.redirs.push({ op: redir, cible: mot.texte });
    else cmd.mots.push(mot.texte);
    mot = null; redir = null;
  };
  const finCmd = () => {
    finMot();
    if (cmd.mots.length || cmd.redirs.length) commandes.push(cmd);
    cmd = { mots: [], redirs: [], entree: '' };
  };
  const ajouter = (t, cite) => { mot = mot || { texte: '', cite: false }; mot.texte += t; if (cite) mot.cite = true; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { ajouter(s[++i] || '', true); continue; }
    if (c === "'") { let f = s.indexOf("'", i + 1); if (f < 0) f = s.length; ajouter(s.slice(i + 1, f), true); i = f; continue; }
    if (c === '"') {
      let f = i + 1;
      while (f < s.length && s[f] !== '"') {
        if (s[f] === '\\') f += 2;
        else if (s[f] === '$' && s[f + 1] === '(') f = finParenthese(s, f + 2) + 1;
        else f++;
      }
      const t = s.slice(i + 1, f); subs.push(...substitutions(t)); ajouter(t.replace(/\\(["\\$`])/g, '$1'), true); i = f; continue;
    }
    if (c === '$' && s[i + 1] === '(') { const f = finParenthese(s, i + 2); subs.push(s.slice(i + 2, f)); ajouter('$()'); i = f; continue; }
    if (c === '`') { let f = s.indexOf('`', i + 1); if (f < 0) f = s.length; subs.push(s.slice(i + 1, f)); ajouter('$()'); i = f; continue; }
    if (c === '#' && mot === null) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; continue; }
    if (c === '\n') {
      finCmd();
      for (const h of heredocs.splice(0)) {
        const corps = [];
        while (i < s.length) {
          let f = s.indexOf('\n', i + 1); if (f < 0) f = s.length;
          const l = s.slice(i + 1, f); i = f;
          if ((h.tab ? l.replace(/^\t+/, '') : l) === h.fin) break;
          corps.push(l);
        }
        h.cmd.entree += corps.join('\n');
        if (!h.cite) subs.push(...substitutions(h.cmd.entree));
      }
      continue;
    }
    if (/\s/.test(c)) { finMot(); continue; }
    if (c === '<' || c === '>' || (c === '&' && s[i + 1] === '>')) {
      if (mot && /^\d+$/.test(mot.texte) && !mot.cite) mot = null;
      finMot();
      if ((c === '<' || c === '>') && s[i + 1] === '(') { const f = finParenthese(s, i + 2); subs.push(s.slice(i + 2, f)); i = f; continue; }
      const op = /^(<<<|<<-|<<|<>|<&|<|&>>|&>|>>|>&|>\||>)/.exec(s.slice(i))[0];
      redir = op; i += op.length - 1; continue;
    }
    if (c === ';' || c === '|' || c === '&' || c === '(' || c === ')') { finCmd(); continue; }
    ajouter(c);
  }
  finCmd();
  return { commandes, subs };
}

// Saute les options de tête (et leur valeur), y compris celles cachées dans une variable ; rend le reste.
function sansOptions(mots, avecValeur = []) {
  let i = 0;
  while (i < mots.length && /^(-.|\$[\w{])/.test(mots[i])) {
    if (mots[i] === '--') { i++; break; }
    i += avecValeur.includes(mots[i]) ? 2 : 1;
  }
  return mots.slice(i);
}

const AFFECTATION = /^[A-Za-z_]\w*\+?=/;
function depouiller(mots) {
  for (;;) {
    while (mots.length && (MOTS_CLES.test(mots[0]) || AFFECTATION.test(mots[0]))) mots = mots.slice(1);
    if (!mots.length) return mots;
    const nom = mots[0].replace(/^.*\//, '');
    if (!Object.hasOwn(PREFIXES, nom)) return [nom, ...mots.slice(1)];
    mots = sansOptions(mots.slice(1), PREFIXES[nom]);
    if (nom === 'timeout') mots = mots.slice(1); // durée
  }
}

function commandes(source, profondeur = 0) {
  if (profondeur > PROFONDEUR_MAX) return [];
  const { commandes: brutes, subs } = decouper(source);
  const r = [];
  const suite = (t) => r.push(...commandes(t, profondeur + 1));
  for (const c of brutes) {
    const mots = depouiller(c.mots);
    r.push({ ...c, mots });
    if (SHELLS.test(mots[0])) {
      const i = mots.findIndex((m, k) => k > 0 && /^-[a-z]*c[a-z]*$/.test(m));
      if (i > 0) suite(mots[i + 1] || '');
      else if (c.entree) suite(c.entree);
    } else if (mots[0] === 'eval') suite(mots.slice(1).join(' '));
  }
  subs.forEach(suite);
  return r;
}

module.exports = { commandes, sansOptions };
