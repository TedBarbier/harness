---
name: release
description: Prépare une release SemVer d'un dépôt — calcule la version suivante et le CHANGELOG à partir des Conventional Commits avec git-cliff, vérifie que la CI est verte et que les MR liées sont fusionnées, prépare la MR de release et le tag (jamais créé sans accord). À utiliser quand un lot de changements est prêt à être livré.
argument-hint: "<dépôt> [major|minor|patch | vide = version calculée]"
---

# /release

Dépôt et niveau : $ARGUMENTS

Appuie le principe « un défaut doit être trouvé par un pair ou un outil » : la version et le
CHANGELOG viennent d'un outil existant, pas d'un calcul à la main. **Début** : des changements
fusionnés sur la branche de livraison depuis le dernier tag. **Fin** : une MR de release relue ; le tag n'est
posé qu'après son accord.

**Branche de livraison** (`<livraison>` plus bas) : celle que nomme le `CLAUDE.md` du dépôt, sinon la
branche par défaut de la forge (`git ls-remote --symref origin HEAD`). Ne la suppose jamais. Pas de
dépôt distant → la branche principale locale, en le disant.

1. **État** — dépôt propre, sur `<livraison>` à jour ; dernier tag (`git describe --tags --abbrev=0`) ;
   pipeline de `<livraison>` vert (`glab ci status`, ou `gh run list` sur GitHub). Rouge → diagnostiquer la CI d'abord, on ne publie pas.
2. **Version et CHANGELOG** — git-cliff, lancé en conteneur (rien à installer sur le poste), image
   **épinglée** (jamais `latest` ; version exacte choisie et vérifiée sur le registre à la première
   mise en place, annotée `# renovate:` pour être suivie) :
   `podman run --rm -v "$PWD:/app:Z" -w /app docker.io/orhunp/git-cliff:<version> --bumped-version`,
   puis la même commande avec `--bump -o CHANGELOG.md`.
   Les options sont à confirmer dans la documentation de la version épinglée. La configuration `cliff.toml` du dépôt traduit les types
   Conventional Commits en rubriques (`feat` → mineure, `fix` → correctif, `!` ou
   `BREAKING CHANGE` → majeure). Pas de `cliff.toml` encore : agent `versions` le propose d'abord
   (TDD : un petit historique de test dont on attend la version et le CHANGELOG, constaté rouge).
3. **Contrôle** — relis le CHANGELOG : un changement visible par les personnes (commande,
   réglage, texte) est écrit en français clair ; une majeure ou un changement qui touche
   les données personnelles, un secret ou la production passe par `securite`
   (`opus`) et une vérification de conformité des données personnelles. Compare à la version demandée en argument : écart → question à l'utilisateur.
4. **Cohérence entre dépôts** — une release de `app` (dépôt d'exemple) qui ajoute une variable
   `APP_*` ou un secret exige la MR `gitops` correspondante, **avant** que Flux ne
   tire la nouvelle image : indique l'ordre.
5. **MR de release** — branche `chore/release-<version>` depuis `<livraison>` : `CHANGELOG.md` et la version
   déclarée par le projet s'il en a une (`Cargo.toml`, `package.json`, `pyproject.toml`…) ; une MR vers
   `<livraison>` (skill `/mr`, en lui donnant cette cible).
   Commit `chore(release): publier <version>`.
6. **Tag** — après fusion et **accord explicite** : `git tag -a v<version>` puis `git push` du
   tag. **Vérifie avant** ce que ce tag déclenche réellement : si la CI de `app`
   ne construit ni ne pousse d'image ou si `gitops` n'a pas encore d'overlay ; tant que ces
   deux maillons n'existent pas, le tag ne livre rien — dis-le à l'utilisateur au lieu de
   présenter la release comme livrée. Une fois en place : la CI construit et pousse l'image
   taguée (SemVer immuable), Flux la déploie via l'overlay. Compte rendu : version, CHANGELOG,
   ordre des MR, ce qui reste.

Retour arrière : une release ne se réécrit pas ; une version défectueuse se corrige par une
version de correctif.
