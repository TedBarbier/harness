---
name: orchestrer
description: Orchestre une tâche de bout en bout — pose toutes les questions d'un coup au début, découpe en étapes, choisit pour chacune l'agent, le modèle et le niveau d'effort selon le barème routage-modeles.md du skill, montre le plan, puis travaille sans interruption et rend compte. À utiliser pour toute tâche qui demande plusieurs agents ou dont la difficulté varie d'une étape à l'autre.
argument-hint: "<la tâche>"
---

# /orchestrer

Tâche : $ARGUMENTS

Barème : [routage-modeles.md](routage-modeles.md) (dans ce dossier ; le lire d'abord). Tu es l'orchestrateur : tu
délègues, tu ne fais toi-même que les petites tâches directes.

Trois phases, dans l'ordre : **questions**, **plan**, **travail**. L'utilisateur n'est sollicité que
pendant la première, sauf blocage complet (étape 7). Une question prévue par un skill suivi en route
(`/release`…) se pose donc en phase 1.

## Phase 1 — Questions

1. **Comprendre** — lis `CLAUDE.md` du dépôt concerné (ou de l'espace de travail si la tâche est
   transverse) et le code utile. Ce que la lecture peut trancher n'est pas une question.
2. **Tout demander d'un coup** — rassemble toutes les décisions qui changent le résultat : périmètre,
   choix techniques, critères de réussite, budget, et chaque **action réelle** à prévoir (commit, push,
   MR, déploiement, configuration). Pose-les en blocs à cocher, option recommandée en premier, en
   plusieurs blocs de suite s'il le faut. Aucune décision ouverte → passe au plan sans rien demander.

## Phase 2 — Plan

3. **Choisir le workflow** — si un skill du projet ou d'un plugin activé couvre la tâche
   (`/release`, `/maj-versions`, `/inspection`, `/planifier`…), suis-le : `/orchestrer` ne fait qu'y
   ajouter le choix du modèle et de l'effort à chaque étape.
4. **Découper** en étapes courtes (TDD : validations et tests d'abord). Pour chaque étape :
   agent, modèle, effort, raison si tu t'écartes de la valeur par défaut de l'agent.
5. **Montrer le plan** sous forme de tableau : `# | étape | agent | modèle | effort | pourquoi`. Si
   `fable` apparaît, dis-le et pourquoi. Puis **enchaîne** : les réponses de la phase 1 valent accord
   pour ce qu'elles couvrent, et pour rien d'autre.

## Phase 3 — Travail

6. **Exécuter** — appelle chaque agent avec `model` et `effort` selon le plan. Étapes
   indépendantes → en parallèle ; étapes dépendantes → dans l'ordre. Lis le résultat de chaque
   étape avant la suivante. Applique les règles d'escalade du barème (au plus deux sans
   en parler, `fable` toujours annoncé).
7. **Imprévu** — ne pose pas de question : prends l'option prudente et réversible, note-la, continue.
   Une action réelle non couverte par la phase 1 n'est pas faite : mets-la de côté et avance sur le
   reste. Ne t'arrête que si plus rien ne peut avancer sans l'utilisateur ; après
   deux escalades sans succès, mets l'étape de côté et expose le blocage au compte rendu.
8. **Vérifier** — tests, validations et relecture lancés réellement, sortie montrée. Un verdict
   d'agent se contrôle avant d'être repris.
9. **Compte rendu** — ce qui a été fait, par quel agent et quel modèle et effort, escalades et
   leur raison, **choix faits en route**, actions en attente d'accord, ce qui reste.
