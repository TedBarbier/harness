# Harness Claude Code

Architecture Claude Code réutilisable pour n'importe quel projet : `CLAUDE.md` et `.claude/`
(agents, skills, hooks, scripts de contrôle, barème de routage des modèles, politique qualité,
conventions de nommage).

## Adopter le harness

1. Copier `CLAUDE.md` et `.claude/` à la racine de votre espace de travail (ou de votre dépôt).
2. Adapter les valeurs entre crochets et les exemples marqués « à adapter » : carte des dépôts
   (`app/`, `gitops/`, `infra/`), groupe GitLab, branche par défaut, hébergement, préfixes
   (`APP_`, `app_…`) et namespaces dans `.claude/conventions-nommage.md`.
3. Vérifier la configuration : `node .claude/ci/check-config.js`.

Aucun secret ici : le hook `protect-secrets.js` en bloque l'écriture.
