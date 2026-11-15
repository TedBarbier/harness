---
name: verifier-config
description: Contrôle mécanique de la configuration Claude Code d'un dépôt — JSON valides (.claude/settings*.json, .mcp.json), aucun caractère Unicode invisible dans les fichiers d'instructions (CLAUDE.md, .claude/**, .mcp.json : injection « rules file backdoor »), en-têtes des agents et skills du projet. À lancer à l'adoption du harness, quand un fichier d'instructions change, et pendant un audit qualité.
argument-hint: "[racine du dépôt, défaut : dossier courant]"
---

# /verifier-config

Lance le script fourni avec ce skill (dans le même dossier que ce fichier) et rapporte sa
sortie telle quelle, sans la réinterpréter :

```bash
node <dossier de ce skill>/verifier-config.js ${ARGUMENTS:-.}
```

Code de sortie 0 = conforme ; 1 = problèmes listés en `KO`. Pour chaque `KO`, propose la correction
(un caractère invisible se retire, il ne s'explique pas) ; rien n'est commité sans accord.
