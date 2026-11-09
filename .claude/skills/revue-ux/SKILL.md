---
name: revue-ux
description: Conçoit ou audite un parcours utilisateur de PhenixBotV3 (page du dashboard, premiers pas, commande ou message du bot, panel admin) avec l'agent ux, puis le fait implémenter par l'agent ui en TDD (tests de rendu d'abord) et vérifie l'accessibilité. À utiliser avant de créer une interface ou un message visible, ou quand des utilisateurs ne comprennent pas comment ça marche.
argument-hint: "<écran, commande ou parcours> [audit]"
---

# /revue-ux

Cible : $ARGUMENTS

1. **UX** — agent `ux` : public, parcours (erreurs et retour arrière compris), maquette texte,
   textes en français, critères d'acceptation. En mode audit : problèmes classés par gravité.
2. **Validation** — montre le parcours et les textes à l'utilisateur ; attends son accord.
3. **ROUGE** — agent `ui` (ou `testeur`) : tests de rendu tirés des critères d'acceptation
   (libellés, état par défaut, erreurs, `label` des champs, construction des embeds). Ils échouent.
4. **VERT** — agent `ui` : templates, composants, styles ou embeds minimaux ; tests verts.
5. **Accessibilité** — contrastes calculés, navigation au clavier, rendu à 360 px si un
   navigateur est disponible ; ce qui n'a pas pu être vérifié est dit.
6. **Relecture** — `relecteur` ; **doc** — `documentaliste` (guide du dashboard, commandes).
   Propose `/mr`.
