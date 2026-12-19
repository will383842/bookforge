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

Non fait ou non branché :

- Lecture du résultat d'une commande (« acceptée » ou « refusée avec la raison ») : le contrat
  partagé n'a pas de `commandesTraitees`. L'écran dit « En attente de prise en compte », propose
  « Vérifier et actualiser » (`verifierEnvoi`, puis relecture de l'état) et n'affiche jamais « c'est
  fait » : la langue n'apparaît dans la liste que quand l'état publié la contient.
- Fiche d'une langue (texte face au français, couverture, Amazon, fichiers) : hors des cinq
  points de 3.8j.
- Source factice et coque de livre : livrées par 3.8e, absentes ; la coque actuelle
  (`app/livre/[id]/layout.tsx`) cherche le livre en base locale. `tests/e2e-ui/langues.spec.ts`
  suppose les deux et n'a pas pu être exécuté.
