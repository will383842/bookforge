# Notes de la tâche 3.8j (Langues)

Décisions (à reporter dans DECISIONS.md à l'intégration ; ce fichier évite de toucher à un
fichier partagé pendant que d'autres branches écrivent) :

1. **Verrou** : l'ajout et la mise à jour exigent `empreinteLivre` non nulle ET l'état général
   « terminé » (règle de `lib/source/commandes.ts`). Français fini mais livre encore au travail :
   message distinct du message exact « Disponible quand le livre français est terminé ».
2. **« Pas encore prête »** : le registre L1 ne porte aucun drapeau « moteur » ; le moteur
   multilingue n'est pas branché. La logique accepte donc un ensemble `nonPretes` (vide
   aujourd'hui) : ces langues sont visibles, non sélectionnables, jamais acceptées par
   `preparerAjout`. À alimenter quand le moteur dira ce qu'il gère.
3. **Alias** : l'exemple partagé stocke le norvégien sous `no`, le registre sous `nb`. Les doublons
   se jugent sur le code canonique (`codeCanonique`). La commande envoie le code du registre.
4. **Prix** : aucun prix estimé n'existe dans le contrat pour un ajout, ni nombre de lecteurs ni
   durée. L'écran affiche « Prix estimé : non mesuré » et le plafond (20 $ par défaut, jamais
   obligatoire de le garder). Le prix d'une mise à jour vient de `estimationMiseAJourCentimes`,
   « non mesuré » si nul, jamais 0.
5. **Titre traduit** : l'outil ne propose pas encore de titre. Will le saisit et coche « Je valide
   ce titre », ou laisse l'outil le proposer (`titreTraduit: null`, à valider avant publication).
6. **Plafond** : 0,01 $ à 1 000 $ par langue, centimes entiers, sans passer par un flottant.
7. **Un identifiant par intention** : réutilisé tant que le contenu de la demande ne change pas ;
   double clic bloqué par un verrou local en plus du verrou de la source.
8. **Import relatif** `shared-pur.ts` : `@bookforge/shared` tire `node:fs` et casse la compilation
   d'un composant client ; `packages/shared` (zone single-writer) n'a pas de sous-chemin pour
   `langues.ts` et `console/commandes.ts`. Repli : import relatif de ces deux fichiers purs.

Corrections de la relecture (PR 29) :

- **Issue d'une commande** : lue dans `commandesTraitees` avec `lib/lecture/issue.ts` repris à
  l'identique de 8f (aucune seconde logique). L'écran dit « Acceptée » ou « refusée avec la
  raison » ; la logique est dans `suivi.ts` (pur, testé). Le module de 8f n'a pas été modifié.
- **Identifiant** : un par intention, oublié dès que l'issue est connue (`Intentions`).
- **« Pas encore prête »** : le registre L1 (`packages/shared/src/langues.ts`) ne porte aucun
  drapeau « moteur prêt » ; la branche reste donc inatteignable dans l'écran réel, et le dit ici.
- **Donnée ancienne** : date et heure complètes ; « GitHub injoignable » quand elle vient du
  cache, « Pas d'internet » seulement si le réseau de l'utilisateur est coupé.
- `apps/studio/package.json` : l'écart avec `lot-1-clarte` (`--hostname 127.0.0.1`, script
  `connexion:github`) vient de la PR 24 (écoute locale) : gardé volontairement.
- `shared-pur.ts` : l'import relatif reste une dette acceptée (pas de sous-chemin client-safe
  dans `packages/shared`, zone single-writer).

Non fait ou non branché :

- **e2e** : `tests/e2e-ui/langues.spec.ts` suppose la source factice et la coque de livre de
  3.8e, absentes de cette branche (la source du livre est volontairement figée sur GitHub,
  sans réglage d'environnement). Ses cinq parcours restent rouges au contrôle complet, aucun
  n'est sauté ni affaibli ; ils passeront après intégration de 3.8e. Aucun parcours e2e n'a
  encore été écrit pour l'issue acceptée/refusée ni pour le hors ligne.
- Fiche d'une langue (texte face au français, couverture, Amazon, fichiers) : hors des cinq
  points de 3.8j.
