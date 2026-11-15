#!/usr/bin/env node
// Hook PreToolUse (Bash) : demande l'accord de l'utilisateur avant toute commande qui agit
// sur le réel (infra, cluster, annuaire, serveur distant, registre, dépôt distant).
// Renvoie `ask` (jamais `deny`) : l'utilisateur reste maître, même en mode auto.
// Les règles sont des données (REGLES) pour être testées et étendues facilement.

const REGLES = [
  // OpenTofu / Terraform : tout ce qui modifie l'état ou l'infra
  { re: /^(tofu|terraform)\s+(.*\s)?(apply|destroy|import|taint|untaint)\b/, why: 'modifie l\'infra ou l\'état OpenTofu' },
  { re: /^(tofu|terraform)\s+(.*\s)?state\s+(rm|mv|push|replace-provider)\b/, why: 'modifie l\'état OpenTofu' },
  // Ansible : un playbook sans --check agit sur les machines
  { re: /^ansible-playbook\b(?!.*\s--check\b)(?!.*\s-C\b)/, why: 'playbook Ansible sans --check' },
  { re: /^ansible\s+\S+\s+(.*\s)?-(m|a)\s/, why: 'commande Ansible ad hoc sur des machines' },
  // Kubernetes / Helm / Flux
  { re: /^kubectl\s+(.*\s)?(apply|create|delete|patch|edit|replace|scale|drain|cordon|uncordon|taint|label|annotate|set|exec|cp)\b/, why: 'modifie le cluster Kubernetes' },
  { re: /^kubectl\s+(.*\s)?rollout\s+(restart|undo|pause|resume)\b/, why: 'modifie un déploiement Kubernetes' },
  { re: /^helm\s+(.*\s)?(install|upgrade|uninstall|rollback|delete)\b/, why: 'modifie une release Helm' },
  { re: /^flux\s+(.*\s)?(bootstrap|install|uninstall|suspend|resume|delete|create)\b/, why: 'modifie Flux' },
  // Annuaire LDAP
  { re: /^(ldapadd|ldapmodify|ldapdelete|ldapmodrdn|ldappasswd)\b/, why: 'modifie l\'annuaire LDAP' },
  // Machines distantes
  { re: /^ssh\s+(?!-T\s+git@)(?!-G\b)(?!-V\b)/, why: 'session ou commande sur une machine distante' },
  { re: /^(scp|sftp)\s/, why: 'copie de fichiers vers ou depuis une machine distante' },
  { re: /^rsync\s+(.*\s)?\S+:\S*/, why: 'synchronisation avec une machine distante' },
  // Dépôts et registres distants
  { re: /^git\s+(.*\s)?push\b/, why: 'publie sur un dépôt distant' },
  { re: /^(podman|docker)\s+(.*\s)?push\b/, why: 'publie une image dans un registre' },
  { re: /^(glab|gh)\s+(repo\s+(create|delete|archive|edit)|release\s+(create|delete)|mr\s+(create|merge|close|approve)|pr\s+(create|merge|close)|issue\s+(create|close|delete|update|note|comment))\b/, why: 'action visible sur GitLab/GitHub' },
  { re: /^(glab|gh)\s+api\s+(.*\s)?(-X|--method)\s*(POST|PUT|PATCH|DELETE)\b/i, why: 'appel d\'API en écriture' },
  // Système local
  { re: /^(rpm-ostree)\s+(install|uninstall|override|rebase|reset|kargs)\b/, why: 'modifie le système (rpm-ostree)' },
  { re: /^systemctl\s+(?!--user\b)(.*\s)?(start|stop|restart|enable|disable|mask)\b/, why: 'modifie un service système' },
];

// Découpe une ligne de commande en commandes simples (&&, ||, ;, |, retours à la ligne, $( ), ` `)
// puis retire les préfixes qui ne changent pas la nature de la commande (sudo, env, VAR=…).
function commandesSimples(ligne) {
  return String(ligne)
    .split(/&&|\|\||[;|\n]|\$\(|`/)
    .map((c) => c.trim().replace(/^[({\s]+/, ''))
    .map((c) => {
      let prev;
      do {
        prev = c;
        c = c.replace(/^(sudo(\s+-\S+)*|env|command|exec|time|nohup|doas)\s+/, '')
             .replace(/^[A-Za-z_][A-Za-z0-9_]*=("[^"]*"|'[^']*'|\S*)\s+/, '');
      } while (c !== prev);
      return c;
    })
    .filter(Boolean);
}

function verdict(ligne) {
  for (const c of commandesSimples(ligne)) {
    const r = REGLES.find((x) => x.re.test(c));
    if (r) return { commande: c, why: r.why };
  }
  return null;
}

module.exports = { verdict, commandesSimples, REGLES };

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
