# Harness Claude Code

Marketplace de plugins Claude Code : garde-fous, revue, infra, qualité et gestion de projet.
Chaque projet active seulement ce dont il a besoin ; une mise à jour du harness arrive partout
par `claude plugin update`, sans recopier de fichiers.

| Plugin | Contenu | Pour |
|---|---|---|
| `harness-core` | Hooks `protect-secrets` (refus) et `garde-commandes` (accord avant action réelle), orchestration automatique ; agents `architecte`, `relecteur`, `securite`, `nommage`, `versions` ; skills `/mr`, `/release`, `/maj-versions`, `/orchestrer`, `/verifier-config` | tous les projets |
| `harness-infra` | Agents `devops` (OpenTofu, Ansible, Kubernetes/GitOps, CI) et `observabilite` | homelab, infra, serveurs |
| `harness-qualite` | Agents `qualite`, `aql-tests`, `aql-revues`, `aql-ia` ; skills `/qualite`, `/inspection` | projets avec données personnelles ou production |
| `harness-gestion` | Agents `chef-de-projet`, `stratege` ; skills `/planifier`, `/point-projet`, `/priorites`, `/nouveau-depot` | projets suivis dans GitLab |

## Installer

Pour soi, sur une machine (toutes les sessions) :

```bash
claude plugin marketplace add https://gitlab.com/TedBarbier/harness.git
claude plugin install harness-core@harness
```

Pour un projet (tous ceux qui l'ouvrent) : copier `modeles/CLAUDE.md` et `modeles/.claude/` à la
racine, adapter, et choisir les plugins dans `.claude/settings.json` (`enabledPlugins`). La
marketplace y est déclarée (`extraKnownMarketplaces`) : Claude Code propose de l'installer à
l'ouverture du projet, y compris sur un hôte distant (VM homelab, connexion SSH de l'app desktop).

Les hooks demandent `node` sur la machine où tourne Claude Code.

## OpenCode

Le même dépôt est aussi un plugin OpenCode (V2, essayé avec la 2.5.1) qui lit les fichiers de `plugins/` :

```bash
opencode plugin add 'git+https://gitlab.com/TedBarbier/harness.git#main'
```

- `harness-core` est actif partout. Les autres suivent `enabledPlugins` du projet (`.claude/settings.json`), comme avec
  Claude Code. Les agents du projet (`.claude/agents/`) sont chargés aussi et passent avant ceux du harness.
- Tous les agents prennent le modèle de la session.
- `protect-secrets` refuse et `garde-commandes` demande l'accord, avec le même code. **En mode automatique** (`--auto`, accès
  complet), OpenCode approuve lui-même ces demandes : seuls les refus de `protect-secrets` tiennent encore.
  Pour les refuser net dans ce cas, déclarer le plugin avec une option dans `opencode.jsonc` :
  `{ "package": "git+https://gitlab.com/TedBarbier/harness.git#main", "options": { "actionsReelles": "deny" } }`.
- OpenCode suit la branche `main` : vérification au démarrage puis toutes les 24 h.
- `CLAUDE.md` est lu par OpenCode s'il n'y a pas d'`AGENTS.md` au même endroit.

## Garde-fous

- `protect-secrets` **refuse** : écriture, lecture ou commande Bash qui touche `.env*`, clés
  (`*.key`, `id_*`, `*.agekey`), kubeconfig, `.netrc`, configs VPN, états OpenTofu ; fichier
  `*.sops.*` non chiffré ; `kind: Secret` en clair.
- `garde-commandes` **demande l'accord** : `tofu apply/destroy`, `ansible-playbook` sans `--check`,
  `kubectl apply/delete/…`, `helm install/upgrade`, `flux bootstrap`, `ldapmodify`, `ssh <hôte>`,
  `scp`/`rsync` distant, `git push`, `podman push`, MR/PR/issues, `rpm-ostree`, `systemctl`.

## Orchestration automatique

Au démarrage de chaque session, `harness-core` charge une courte règle (`hooks/orchestration.md`) : Claude lance seul
l'agent ou le skill adapté, et relit avant un commit important. Les petites demandes restent directes. Les actions réelles
demandent toujours l'accord. Pour la couper : `"env": {"HARNESS_ORCHESTRATION": "off"}` dans `.claude/settings.json`.

`/orchestrer` travaille en trois phases : toutes les questions, puis le plan, puis le travail sans interruption.

## Développer

```bash
node --test tests/*.test.js  # tests des hooks et du plugin OpenCode
node ci/check-config.js      # cohérence : marketplace, agents, barème, références, Unicode invisible
claude plugin validate .     # manifestes
```
