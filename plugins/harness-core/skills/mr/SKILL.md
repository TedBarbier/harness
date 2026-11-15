---
name: mr
description: Prépare une merge request (GitLab) ou pull request (GitHub) propre — branche par sujet, commits Conventional Commits, vérifications locales, description avec ordre de fusion si plusieurs dépôts — et ne pousse ni ne crée rien sans accord explicite. À utiliser quand un changement est prêt à être relu.
argument-hint: "[titre ou n° d'issue]"
---

# /mr

Sujet : $ARGUMENTS

1. **État** — `git status`, `git diff`, branche courante. Sur la branche par défaut → créer
   `feat/<n°>-<sujet>`, `fix/<n°>-<sujet>` ou `chore/<sujet>` (convention du projet si elle existe).
2. **Vérifier** — lancer réellement les tests, le lint et les validations du projet ; montrer la
   sortie. Rouge → on corrige avant la MR, on ne contourne pas.
3. **Commits** — Conventional Commits (`type(portée): résumé à l'impératif`), petits et cohérents.
   Montrer la liste des commits proposés ; **pas de commit sans accord**.
4. **Description** — quoi et pourquoi, comment tester, risques, issue liée (`Closes #n`). Si le
   changement touche plusieurs dépôts : une MR par dépôt et **l'ordre de fusion** dans chacune.
5. **🔒 Accord** — montrer les commandes exactes (`git push -u origin <branche>`, puis
   `glab mr create --fill --draft` ou `gh pr create --draft`) et attendre un « oui » explicite.
6. **Compte rendu** — lien de la MR, CI lancée (`glab ci status` / `gh pr checks`), ce qui reste.
