#!/usr/bin/env node
// Hook PreToolUse (Bash) : demande l'accord de l'utilisateur avant toute commande qui agit
// sur le réel (infra, cluster, annuaire, serveur distant, registre, dépôt distant).
// Renvoie `ask` (jamais `deny`) : l'utilisateur reste maître, même en mode auto.
// Les règles sont des données (REGLES) pour être testées et étendues facilement.

const { commandes, sansOptions } = require('./analyse-commande.js');

// Options globales suivies d'une valeur, à sauter pour trouver la sous-commande.
const K8S = ['-n', '--namespace', '--context', '--kube-context', '--kubeconfig', '--cluster', '--user', '--as', '-s', '--server'];
const GLOBALES = { git: ['-C', '-c', '--git-dir', '--work-tree', '--namespace'], kubectl: K8S, helm: K8S, flux: K8S, glab: ['-R', '--repo'], gh: ['-R', '--repo'] };

const LOCAL = /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/;
const ECRITURE = /^(POST|PUT|PATCH|DELETE)$/i;
// Méthode HTTP explicite : -X POST, -XPOST, --request=POST, --method POST
function methode(mots) {
  for (let i = 0; i < mots.length; i++) {
    const m = /^(?:-X=?|--request=|--method=)(.+)$/.exec(mots[i]);
    if (m) return m[1];
    if (/^(-X|--request|--method)$/.test(mots[i])) return mots[i + 1] || '';
  }
  return null;
}
function apiEcrit(mots) {
  if (mots[1] === 'graphql') return mots.some((m) => /(^|=)\s*mutation\b/.test(m));
  const m = methode(mots);
  return m ? ECRITURE.test(m) : mots.some((x) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(x));
}
function curlEcrit(mots) {
  if (mots.some((m) => LOCAL.test(m))) return false;
  const m = methode(mots);
  if (m) return ECRITURE.test(m);
  return !mots.some((x) => /^(-G|--get)$/.test(x)) && mots.some((x) => /^(-d|-F|-T|--data(-\w+)?|--json|--form|--upload-file)(=|$)/.test(x));
}

// `re` porte sur « commande sous-commande … » sans options de tête ; `si` affine sur les mots.
const REGLES = [
  // OpenTofu / Terraform : tout ce qui modifie l'état ou l'infra
  { re: /^(tofu|terraform) (apply|destroy|import|taint|untaint)\b/, why: 'modifie l\'infra ou l\'état OpenTofu' },
  { re: /^(tofu|terraform) state (rm|mv|push|replace-provider)\b/, why: 'modifie l\'état OpenTofu' },
  // Ansible : un playbook sans --check agit sur les machines
  { re: /^ansible-playbook\b/, si: (m) => !m.some((x) => /^(--check|-C|--syntax-check|--list-(hosts|tasks|tags)|--version)$/.test(x)), brut: true, why: 'playbook Ansible sans --check' },
  { re: /^ansible /, si: (m) => m.some((x) => x === '-m' || x === '-a'), why: 'commande Ansible ad hoc sur des machines' },
  // Kubernetes / Helm / Flux
  { re: /^kubectl (apply|create|delete|patch|edit|replace|scale|drain|cordon|uncordon|taint|label|annotate|set|exec|cp)\b/, why: 'modifie le cluster Kubernetes' },
  { re: /^kubectl rollout (restart|undo|pause|resume)\b/, why: 'modifie un déploiement Kubernetes' },
  { re: /^helm (install|upgrade|uninstall|rollback|delete)\b/, why: 'modifie une release Helm' },
  { re: /^flux (bootstrap|install|uninstall|suspend|resume|delete|create)\b/, why: 'modifie Flux' },
  // Annuaire LDAP
  { re: /^(ldapadd|ldapmodify|ldapdelete|ldapmodrdn|ldappasswd)\b/, why: 'modifie l\'annuaire LDAP' },
  // Machines distantes
  { re: /^ssh /, si: (m) => !(/^-[GV]$/.test(m[1]) || (m[1] === '-T' && /^git@/.test(m[2] || ''))), brut: true, why: 'session ou commande sur une machine distante' },
  { re: /^(scp|sftp) /, brut: true, why: 'copie de fichiers vers ou depuis une machine distante' },
  { re: /^rsync /, si: (m) => m.slice(1).some((x) => !x.startsWith('-') && /^[^/]+:/.test(x)), brut: true, why: 'synchronisation avec une machine distante' },
  // Dépôts et registres distants
  { re: /^git push\b/, why: 'publie sur un dépôt distant' },
  { re: /^(podman|docker) (image |manifest )?push\b/, why: 'publie une image dans un registre' },
  { re: /^(npm|pnpm|yarn|bun|cargo|uv|poetry) publish\b/, si: (m) => !m.includes('--dry-run'), why: 'publie un paquet' },
  { re: /^(glab|gh) (repo (create|delete|archive|edit)|release (create|delete)|mr (create|merge|close|approve)|pr (create|merge|close)|issue (create|close|delete|update|note|comment))\b/, why: 'action visible sur GitLab/GitHub' },
  { re: /^(glab|gh) api\b/, si: (m) => apiEcrit(m.slice(1)), why: 'appel d\'API en écriture' },
  { re: /^curl /, si: curlEcrit, brut: true, why: 'requête HTTP en écriture' },
  // Système local
  { re: /^rpm-ostree (install|uninstall|override|rebase|reset|kargs)\b/, why: 'modifie le système (rpm-ostree)' },
  { re: /^systemctl (start|stop|restart|enable|disable|mask)\b/, si: (m, brut) => !brut.includes('--user'), why: 'modifie un service système' },
];

function verdict(ligne) {
  for (const { mots } of commandes(ligne)) {
    if (!mots.length) continue;
    const nets = [mots[0], ...sansOptions(mots.slice(1), Object.hasOwn(GLOBALES, mots[0]) ? GLOBALES[mots[0]] : [])];
    const r = REGLES.find((x) => {
      const m = x.brut ? mots : nets;
      return x.re.test(m.join(' ')) && (!x.si || x.si(m, mots));
    });
    if (r) return { commande: mots.join(' '), why: r.why };
  }
  return null;
}

module.exports = { verdict, REGLES };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('end', () => {
    let input = {};
    try { input = JSON.parse(raw || '{}'); } catch { process.exit(0); }
    const v = verdict((input.tool_input || {}).command || '');
    if (v) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: `Action réelle (${v.why}) : « ${v.commande.slice(0, 120)} ». Accord explicite requis.`,
        },
      }));
    }
    process.exit(0);
  });
}
