---
name: support
description: Trie les tickets d'assistance GitLab Service Desk (ou un ticket donné) avec l'agent support — question de clarification à poser au client, reproduction et correction, ou réponse — et prépare les brouillons et issues techniques, sans jamais écrire au client à la place de l'utilisateur. À utiliser quand le démarrage de session signale des tickets, ou sur demande.
argument-hint: "[référence du ticket, ex. phenixbotv3#12 | vide = tous les tickets ouverts]"
---

# /support

Cible : $ARGUMENTS (vide = tous les tickets Service Desk ouverts du groupe)

1. **Tri** — agent `support` : liste qualifiée, du plus urgent au moins urgent. Un incident de
   sécurité ou de données passe avant tout (agents `securite` et `vie-privee`).
2. **Présenter** à l'utilisateur, ticket par ticket : diagnostic, brouillon de réponse, action
   proposée. Rappelle qu'un commentaire normal sur un ticket Service Desk **part par e-mail au
   client** : c'est l'utilisateur qui relit et envoie.
3. **Selon sa décision**, pour chaque ticket :
   - **clarification** → il envoie le brouillon (éventuellement corrigé) ; proposer de le
     s'assigner (`glab issue update <n> -R groupe-exemple/<dépôt> --assignee <lui>`) ;
   - **bug reproductible** → issue technique `type/bug` sans donnée client, liée au ticket
     (agent `chef-de-projet`, avec accord), puis `/bug` dans le dépôt concerné — test qui
     reproduit d'abord, avec des valeurs fictives ;
   - **réponse simple** → il envoie la réponse ; fermeture du ticket avec son accord.
4. **Note interne** (invisible du client) seulement si l'utilisateur la demande, avec le texte validé.
5. **Compte rendu** — tickets traités, brouillons à envoyer, issues créées, tickets restants.
