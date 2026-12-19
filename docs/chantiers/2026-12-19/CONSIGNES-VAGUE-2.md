# Consignes de codage, deuxième vague (tâches lançables tout de suite)

Cadre commun : lis `CLAUDE.md` du dépôt. Branche de départ `origin/lot-1-clarte`, PR en BROUILLON vers `lot-1-clarte`. Ne touche qu'aux fichiers autorisés. Aucun secret, aucun extrait réel du livre « Le Second », aucun appel payant à un modèle. N'affaiblis aucun test. Messages, code et commentaires en français, comme le dépôt. `DECISIONS.md` est énorme : cherche dedans, ne le lis pas en entier.

## Tâche 3.8a : contrat de suivi de la console et douze exemples

Branche : `claude/tache-3-8a-contrat-console`. À lire : `CONSOLE.md` (§ 2 et 3), `AUTEUR.md`, `LANGUES.md`, dans ce dossier.

Fichiers autorisés : `packages/shared/src/console/**` (nouveau), une ligne d'export dans `packages/shared/src/index.ts`.

But : un seul format relie le moteur (qui écrit `etat.json`) et les écrans (qui le lisent). Aucun écran, aucun accès réseau, aucune modification du moteur dans cette tâche.

1. `etat.ts`, schéma Zod strict `etatLivreSchema`, avec `version: 1` obligatoire :
   - identité : identifiant, titre, sous-titre, nom d'auteur et version de sa fiche, type, style affiché ;
   - dates ISO de création et de mise à jour, longueur visée, format papier ;
   - état général : brouillon, en cours, à toi de jouer, arrêté, crédits épuisés, plafond atteint, en panne, terminé, ancien ;
   - sept étapes et leur état ; un contrôle non exécuté vaut « non fait », jamais « réussi » ;
   - chapitres : numéro, titre, état (à écrire, en écriture, en relecture, prêt, à revoir), empreinte du texte, nombre de mots, chemin du texte ;
   - accord attendu, ou nul : sommaire, début, livre fini, avec l'empreinte du contenu lu ;
   - dépense en centimes ENTIERS de dollar, plafond, détail par étape, langue et compte A, B, C ;
   - schémas, couverture, fichiers publiés ; cause de panne en français, sans détail interne ;
   - langues : code BCP 47, nom français, état (pas commencée, en cours, à lire, prête, à mettre à jour), titre traduit, empreinte du français traduit, dépense, plafond. Le code de langue est une chaîne validée, pas une liste limitée à fr et en.
2. Règles croisées refusées par le schéma : « à toi de jouer » sans accord attendu ; langue commencée avant la fin du livre français ; « prête » alors que l'empreinte du français traduit diffère de l'actuelle ; numéros de chapitre en double ; somme du détail différente du total ; chemin de fichier absolu ou contenant `..`.
3. `commandes.ts`, union discriminée Zod : lancer, accord, refaire un chapitre, commenter un passage, remplacer une phrase, refaire un schéma, arrêter, reprendre, changer le plafond, ajouter une ou plusieurs langues, mettre une langue à jour, mettre la biographie à jour, déclarer la publication. Chaque commande porte `version`, un identifiant unique et, si elle répond à un texte lu, l'empreinte de ce texte. « À revoir » exige une remarque non vide. Longueurs maximales partout.
4. `lire.ts` : `lireEtat(inconnu)` rend un résultat typé (valide, version inconnue, invalide) et ne lève jamais d'exception ; `empreintePerimee(commande, etat)`.
5. `exemples/` : douze livres d'exemple typés, entièrement fictifs, couvrant chaque état général, les trois accords, et un livre terminé avec anglais prêt, norvégien en cours et allemand à mettre à jour.

Tests attendus : chaque exemple est valide ; chaque état et chaque accord a au moins un exemple ; un test rouge pour chaque règle croisée ; version inconnue refusée proprement ; aucune commande avec empreinte périmée acceptée. Vérifie avec `pnpm vitest run packages/shared/src/console`, `pnpm typecheck`, eslint et prettier sur les fichiers touchés.

## Tâche 5.1 : livre piégé pour tester les juges

Branche : `claude/tache-5-1-livre-piege`. À lire : `chaine.md` § 3 (« Vérifier que les juges voient les défauts »), `CORRECTIONS.md` (lignes 5.1), `packages/cli/calibration/LISEZMOI.md`, deux étalons existants et la commande `calibrate` dans `packages/cli/src/commands`.

Fichiers autorisés : `packages/cli/calibration/**`, le fichier de la commande `calibrate`, son test et ses aides dans `packages/cli/src/lib`. INTERDIT : `packages/prompts/**` (la PR #6 réécrit les consignes des juges), `packages/tribunal/**`, `apps/**`.

But : prouver qu'un juge voit un défaut posé exprès, avant de lui confier un vrai livre.

1. Un fichier français par défaut, préfixe `piege-` : sujet absent de l'ouverture ; beau mais creux ; terme technique non expliqué au chapitre 5 ; fait faux (273 pages au lieu de 237) ; anecdote datée sans origine ; deux passages qui se contredisent ; aucune chose apprise ; voix différente ; fautes plantées ; 900 mots arides au milieu ; mythe connu présenté comme vrai (les deux hémisphères du cerveau) ; chiffre du texte différent de celui du schéma. Plus deux témoins sains, `temoin-`. Textes originaux, inventés pour le test, faciles à lire, longueur d'un vrai passage, sur des sujets différents du « Second ».
2. Chaque piège déclare : le défaut, le juge attendu, la phrase exacte fautive (vérifiée présente mot pour mot par le code) et le nombre de réussites exigé sur trois : 3 pour un fait faux et une contradiction, 2 ailleurs.
3. `calibrate` : option pour juger chaque piège trois fois ; réussite seulement si le défaut est trouvé AVEC la bonne citation ; un témoin refusé fait échouer la commande ; une citation introuvable annule le constat ; code de sortie non nul en cas d'échec. Le comportement actuel sans l'option ne change pas.
4. Un défaut qu'aucun juge actuel ne peut recevoir (schéma, voix) est marqué « en attente du juge », affiché « non exécuté », jamais « réussi ».
5. LISEZMOI complété : ces textes sont écrits par une IA et ne remplacent pas de vrais lecteurs.

Tests attendus, en mode simulé seulement : un faux juge qui rate un piège fait échouer la commande ; un faux juge qui trouve le défaut avec une mauvaise citation aussi ; témoin refusé = échec ; 2 sur 3 accepté, sauf pour les deux cas à 3 sur 3. Vérifie avec vitest ciblé, `pnpm typecheck`, eslint et prettier.
