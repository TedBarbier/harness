# Mesure du harness

Chaque agent est comparé à Claude sans harness : même modèle, même effort, mêmes outils, même consigne,
mêmes dépôts factices. Un juge (Sonnet) note ensuite la réponse contre une liste de défauts plantés,
sans savoir quel bras l'a produite.

```
node evals/hooks-corpus.js                              # hooks, gratuit
python3 evals/run.py --essais 3 --cas securite versions # agents, consomme du quota
```

Les résultats sont gardés dans `evals/results/` (ignoré par git) et réutilisés. Les supprimer après une
modification d'agent, ou écrire ailleurs avec `--res <dossier>`, sinon l'ancienne mesure est relue.
`--bras harness` ne lance que l'agent ; `--budget 5` ne lance plus rien au-delà de 5 $ (les essais en cours finissent).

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
améliore la santé du code » font taire les défauts jugés mineurs ou incertains.

**Version 2 du relecteur** (section « Doutes », recherche des oublis, Sonnet par défaut), mesurée avec Sonnet :

| Changements | Sans harness | `relecteur` v1 | `relecteur` v2 |
|---|---|---|---|
| Les 5 ci-dessus, 6 défauts, 3 essais | 16/18 | 12/18 | 18/18 (**biaisé**) |
| 3 changements jamais vus, 6 défauts, 2 essais | 5/12 | non mesuré | 4/12 |

Le 18/18 ne prouve rien : la nouvelle liste de contrôle a été écrite en connaissant ces défauts. Sur des changements
neufs, le relecteur fait jeu égal avec Claude seul et ne trouve pas plus de bugs. Tous deux ratent plus de la moitié de
ces défauts : une relecture ne remplace ni les tests ni un audit de sécurité. Ne pas ajuster la consigne sur les cas
`ticket`, `autorole` et `ajout`, sinon ils perdent leur valeur.

### Agents des autres plugins (`cas_autres.py`, 1 essai par bras)

| Agent | Modèle | Sans harness | Avec harness | Ce que Claude seul a manqué |
|---|---|---|---|---|
| chef-de-projet | Sonnet | 8/10 | 10/10 | critères d'acceptation, tests d'abord |
| stratege | Opus | 8/8 | 8/8 | |
| devops | Sonnet | 12/12 | 12/12 | |
| observabilite | Sonnet | 7/10 | 10/10 | a mis l'adresse du destinataire en label, alerte sans `for` |
| aql-ia | Opus | 7/9 | 9/9 | version non épinglée, contrôles automatiques |
| aql-revues | Opus | 7/7 | 7/7 | |
| aql-tests | Sonnet | 6/8 | 8/8 | un critère non codé, raisonnement par condition |
| qualite | Opus | 7/8 | 8/8 | taux d'élimination des défauts |

Un seul essai et des vérités écrites en connaissant les consignes des agents : c'est une vérification que chacun
fonctionne, pas une preuve de gain.

### Déclenchement automatique (`declenchement.py`, Opus)

Avec la règle chargée au démarrage (`hooks/orchestration.md`), 1 essai par demande : 11/11 demandes ordinaires, dont le
commit important, lancent le bon agent ou skill ; 5/5 demandes neutres ne lancent rien. Avec « utilise le sous-agent
adapté » : 3/5, puis 4/4 en rejouant les deux ratés (cause non établie). La règle a ensuite été réordonnée après relecture
(plusieurs étapes avant spécialiste) : cette dernière version n'est pas remesurée.

Avant cette règle :

| Élément | Demande ordinaire | Avec « utilise le sous-agent adapté » |
|---|---|---|
| 5 agents | 0/15 | 10/10 |
| 5 skills | 15/15 | non testé |
| 4 demandes neutres | 12/12 sans déclenchement | non testé |

### Dans OpenCode (`declenchement_opencode.py`, DeepSeek V4.1 Flash gratuit, 2 essais)

Demandes ordinaires : 22/22 lancent le bon agent ou skill, commit important compris. Demandes neutres : 10/10 ne lancent rien.
C'est aussi la première mesure de la règle réordonnée. Seul le choix de l'agent est mesuré, pas la qualité de son travail
avec DeepSeek.

### Skills (`skills.py`, Sonnet, 2 essais) : 10/10 réussis

Contrôles simples (faits et mots clés), faits avant la refonte de `orchestrer` et de `release` : ces deux-là sont à remesurer.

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
- Non mesurés : longues tâches réelles, effet de l'orchestration automatique sur la qualité et le coût du résultat final.
