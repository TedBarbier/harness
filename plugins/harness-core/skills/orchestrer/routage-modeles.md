# Routage des modèles et de l'effort (orchestration)

Référence du skill `/orchestrer` (plugin `harness-core`), lue à la demande. À chaque session, seul
le résumé `hooks/orchestration.md` est chargé.

La session principale est l'**orchestrateur** : elle découpe le travail, confie chaque étape à
l'agent adapté et **choisit le modèle et l'effort** de chaque appel selon ce barème. Ce fichier
l'autorise explicitement à passer les paramètres `model` et `effort` à l'outil Agent ; sans
raison de s'en écarter, elle laisse les valeurs par défaut de l'agent (son en-tête).

## Modèles

| Modèle   | Pour quoi |
|----------|-----------|
| `haiku`  | lecture, recherche, tri, tâches mécaniques — le plus rapide et le moins cher |
| `sonnet` | implémentation et tests selon un plan clair — meilleur rapport vitesse/qualité |
| `opus`   | plan, revue, sécurité, RGPD, infra de production — défaut des tâches délicates |
| `fable`  | raisonnement le plus exigeant, problèmes longs non résolus par `opus` — le plus cher |

Prix : voir la tarification Anthropic à jour (pas de chiffres ici, ils périment).

Effort : `low` < `medium` < `high` (tous les modèles) < `xhigh` < `max` (`opus` et `fable` seulement).

## Valeurs par défaut des agents

| Agent             | Modèle   | Effort   | Pourquoi                                         |
|-------------------|----------|----------|--------------------------------------------------|
| `architecte`      | `opus`   | `high`   | un mauvais plan coûte plus cher que le plan      |
| `devops`          | `sonnet` | `high`   | manifests, rôles, CI suivant des règles écrites  |
| `observabilite`   | `sonnet` | `medium` | métriques, règles d'alerte, tableaux de bord     |
| `chef-de-projet`  | `sonnet` | `medium` | découpage en issues, suivi d'avancement          |
| `relecteur`       | `sonnet` | `medium` | presque aussi bon qu'`opus` en revue, bien moins cher ; `opus` si zone sensible (règle 1) |
| `securite`        | `opus`   | `high`   | une faille manquée coûte cher                    |
| `qualite`         | `opus`   | `medium` | pilotage AQL, indicateurs, feu vert de production |
| `aql-tests`       | `sonnet` | `high`   | analyse méthodique de l'adéquation des tests     |
| `aql-revues`      | `opus`   | `medium` | inspections et audits : jugement contre les sources |
| `aql-ia`          | `opus`   | `medium` | sécurité des artefacts générés par l'IA          |
| `nommage`         | `sonnet` | `medium` | application de règles écrites, recherche de cohérence |
| `versions`        | `sonnet` | `medium` | lecture de changelogs, verdict sur les MR de dépendances, préparation de release (plancher `opus` si sécurité / production) |
| `stratege`        | `opus`   | `medium` | SWOT, coût / valeur : jugement et hypothèses     |

## Barème par type de tâche (surcharge à l'appel)

| Tâche                                                              | Modèle   | Effort   |
|--------------------------------------------------------------------|----------|----------|
| Explorer, chercher, lister, résumer des logs (agent `Explore` ou autre) | `haiku`  | `low`    |
| Mécanique : renommage, ligne de CHANGELOG, reformatage, copie de fichiers | `haiku`  | `medium` |
| Documentation                                                      | `sonnet` | `low`    |
| Planification en issues, point d'avancement (`/planifier`, `/point-projet`) | `sonnet` | `medium` |
| Diagnostic de pipeline CI                                           | `sonnet` | `medium` |
| Tests (phase rouge) et code minimal (phase verte) selon un plan validé | `sonnet` | `medium`/`high` |
| Manifests, rôles Ansible, OpenTofu sans impact production          | `sonnet` | `high`   |
| Plan d'une fonctionnalité, d'un module, d'un composant             | `opus`   | `high`   |
| Revue de diff ordinaire (gros diff : `high`)                       | `sonnet` | `medium` |
| Revue de diff sensible (sécurité, données personnelles, production) | `opus`   | `medium`/`high` |
| Sécurité, secrets, RGPD, données personnelles                      | `opus`   | `high`   |
| Audit qualité (`/qualite`) ; feu vert de mise en production : effort `high` | `opus` | `medium` |
| Inspection formelle d'un artefact critique (`/inspection`)          | `opus`   | `high`   |
| SWOT, plus / moins, coût / valeur (`/priorites`) | `opus` | `medium` |
| Changement touchant la production réelle (réseau, stockage, accès, migration destructive, plan de `tofu apply` / playbook) | `opus` | `high` |
| Incident de production                                              | `opus`   | `high`   |
| Décision d'architecture transverse et difficile à défaire, ou problème toujours non résolu après `opus` `xhigh` | `fable` | `high` |

## Règles

1. **Plancher** : jamais en dessous de `opus` pour la sécurité, les secrets, les données personnelles, la
   production réelle et les migrations destructives, même si la tâche paraît petite.
2. **Escalade** : un échec réel (test rouge inexpliqué après correction, verdict bloquant
   répété du relecteur, sortie incohérente) → d'abord l'effort d'un cran, puis le modèle
   (`haiku` → `sonnet` → `opus` → `fable`). Au plus **deux escalades** sans en parler à
   l'utilisateur ; au-delà, abandonner cette étape, finir le reste et lui exposer le blocage.
3. **`fable` est toujours annoncé** à l'utilisateur avant l'appel, avec la raison (nettement plus cher qu'`opus`).
4. **Désescalade** : une grosse tâche se découpe ; les sous-tâches simples (lecture, inventaire,
   mécanique) partent vers `haiku`, même au milieu d'un travail délicat.
5. **Pas d'agent pour une tâche triviale** : une lecture de fichier ou une petite modification
   se fait directement, sans sous-agent.
6. **Traçabilité** : le plan d'orchestration annonce, pour chaque étape, l'agent, le modèle et
   l'effort choisis ; le compte rendu final signale toute escalade et sa raison.
7. **Orchestration automatique** : la session principale est orchestrateur d'office, par le hook
   `SessionStart` qui charge `hooks/orchestration.md`. Pour la couper : `HARNESS_ORCHESTRATION=off`
   dans `env` des réglages. Modèle et effort de la session : `/model`, `/effort`, ou
   `.claude/settings.local.json` du projet.
