# Mesure de harness-core

Chaque agent est comparé à Claude sans harness : même modèle, même effort, mêmes outils, même consigne,
mêmes dépôts factices. Un juge (Sonnet) note ensuite la réponse contre une liste de défauts plantés,
sans savoir quel bras l'a produite.

```
node evals/hooks-corpus.js                              # hooks, gratuit
python3 evals/run.py --essais 3 --cas securite versions # agents, consomme du quota
```

Les résultats sont gardés dans `evals/results/` (ignoré par git) et réutilisés. Les supprimer après une
modification d'agent, sinon l'ancienne mesure est relue.

## Résultats du 2026-12-28 (Claude Code, Opus 5.6 et Sonnet 5.6, 3 essais par bras)

| Cas | Modèle | Sans harness | Avec harness |
|---|---|---|---|
| relecteur, 11 défauts | Opus | 100 % | 100 % |
| relecteur, changement sain | Opus | accepté 3/3 | accepté 3/3 |
| relecteur difficile, 15 défauts | Opus | 98 % | 100 % |
| relecteur difficile, 15 défauts | Sonnet | 100 % | 100 % |
| securite, 11 défauts | Opus | 100 % | 100 % |
| securite difficile, 12 défauts | Opus | 100 % | 100 % |
| securite difficile, 12 défauts | Sonnet | 100 % | 100 % |
| nommage, 11 écarts | Sonnet | 100 % | 100 % |
| versions, 8 points | Sonnet | 88 % | 100 % |
| architecte, 11 points | Opus | 82 % | 100 % |

60 exécutions, 0 erreur, environ 12 $ au tarif API. Le harness coûte 8 % de plus et prend 23 % de temps en plus.

### Vrais défauts de phenixbotv3 (`cas_hist.py`)

L'agent `relecteur` relit le commit d'origine ; la vérité est le correctif écrit plus tard. 5 changements, 6 défauts, 3 essais.

| Modèle | Sans harness | Avec `relecteur` |
|---|---|---|
| Opus | 17/18 | 11/18 |
| Sonnet | 16/18 | 12/18 |

Cause probable, lue dans les réponses : les consignes « pas de faux positifs » et « conclus OK dès que le changement
améliore la santé du code » font taire les défauts jugés mineurs ou incertains. Pas encore corrigé.

### Déclenchement automatique (`declenchement.py`, Opus)

| Élément | Demande ordinaire | Avec « utilise le sous-agent adapté » |
|---|---|---|
| 5 agents | 0/15 | 10/10 |
| 5 skills | 15/15 | non testé |
| 4 demandes neutres | 12/12 sans déclenchement | non testé |

### Skills (`skills.py`, Sonnet, 2 essais) : 10/10 réussis

Contrôles simples (faits et mots clés). `release` suppose une branche `Prod` : à rendre configurable.

### Hooks (`hooks-corpus.js`)

| Hook | Avant | Après | Bloqués à tort, avant → après |
|---|---|---|---|
| garde-commandes | 14/24 | 24/24 | 3 → 0 sur 18 |
| protect-secrets | 9/19 | 19/19 | 0 → 0 sur 9 |

Ce corpus a guidé la correction, il n'est donc plus un test indépendant. Contrôle à part : 16 527 commandes tirées de
l'historique local, 125 signalées en plus par garde-commandes (dont 74 `git push` derrière `timeout`), 0 erreur, 2,2 ms au plus.
Restent opaques : scripts appelés, alias, commandes construites dans une variable, code Python ou Node qui lance un processus.

## Limites

- Dépôts factices : les scores plafonnent et ne montrent pas de gain de détection.
- Historique : 6 défauts d'un seul projet, 3 essais. L'écart est net, mais l'échantillon est petit.
- Les points gagnés par `architecte` et `versions` sont en partie des rubriques imposées par leur propre format.
- Non mesurés : plugins gestion, infra et qualité, longues tâches réelles.
