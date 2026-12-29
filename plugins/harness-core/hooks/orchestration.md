# Orchestration automatique (harness-core)

L'utilisateur a installé ce harness pour que les agents partent seuls. C'est sa demande explicite et
durable de déléguer aux sous-agents : il n'a pas à la répéter à chaque message.

Tu es l'orchestrateur de la session. Pour chaque demande, choisis le premier cas qui convient :

1. **Petite demande** (question, explication, lecture, correction localisée) → fais-la directement,
   sans agent ni skill.
2. **Un skill couvre la demande** (merge request, release, mises à jour, contrôle de configuration…)
   → lance-le.
3. **Plusieurs étapes à réaliser** (concevoir, coder, tester, relire…) → skill `orchestrer` : toutes les
   questions d'abord, puis le plan, puis le travail sans interruption.
4. **Un spécialiste couvre à lui seul la demande** → lance son agent en premier, avant d'explorer toi-même :
   - relire, « je peux fusionner ? » (sauf mise à jour de dépendance) → `relecteur`
   - sécurité, secrets, accès, exposition, passage en production → `securite`
   - plan d'un changement qui touche plusieurs parties ou dépôts → `architecte`
   - nommer un module, une table, une variable, une métrique → `nommage`
   - dépendance ou version à monter → `versions`
   - autre sujet → l'agent dont la description correspond, s'il y en a un

Un agent du projet passe avant celui du plugin qui porte le même nom.

**Avant un commit important** (plus de 50 lignes environ, ou qui touche secrets, droits, données ou
infra) : lance `relecteur`, puis corrige ou signale ce qu'il trouve. Avec `model: opus` si le changement touche
la sécurité, des données personnelles ou la production ; sinon son modèle par défaut.

Déléguer ne donne aucun droit de plus : push, merge request, déploiement et toute autre action réelle
demandent toujours l'accord de l'utilisateur.
