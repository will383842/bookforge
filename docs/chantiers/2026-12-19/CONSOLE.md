# Console BookForge complète : conception

Chemins relatifs à la racine du dépôt, et à `apps/studio/src` quand ils commencent par `app/`, `lib/` ou `components/`. **[V]** = vérifié dans le code ou la documentation, **[S]** = supposé ou proposé. Lecture seule : rien lancé, rien modifié.

**ESCALADE : jeton GitHub, dépôt d'image et validation des réponses (sécurité) → `eq-auditeur` sécurité (Opus), avant de coder 3.8b.**

## 1. Existant

**Le conflit central [V].** Toute la console lit et écrit la base Postgres locale (`lib/donnees.ts`) et commande par `poserCommande` (l. 419) vers un worker local. Les nouveaux livres vivront sur GitHub : sans nouvelle source de données, la console ne les verra pas. Elle exige aussi Docker, qui sature la mémoire du PC.

| Écran | Marche [V] | Confus ou manquant [V] |
|---|---|---|
| Menu (`lib/navigation.ts`, `components/barre-laterale.tsx`) | À gauche, testé | « Personas » |
| Bibliothèque (`app/page.tsx`) | Couvertures, reprise, corbeille | Une carte par langue ; erreur « `bookforge up` » ; « dix-sept juges » |
| Nouveau livre (`app/nouveau/formulaire.tsx`) | 3 étapes, estimation | Curseurs, boucles, chapitres forcés. Manquent sujet, lecteur en texte libre, histoires, type, style, format papier, plafond. Case anglais l. 308-313 |
| Suivi (`app/run/[id]/page.tsx`) | Progression, cause de pause en français | Environ 120 étapes techniques, pas de dollars. **Bug l. 42 : journal non filtré par livre** |
| Manuscrit (`app/livre/[id]/page.tsx`) | Sommaire, comparaison, correction | Texte brut avec balises (l. 146) ; français en dur (l. 33) |
| Validation (`checkpoint/`) | Synthèse, renvoi avec notes | Un seul accord au lieu de trois. Le worker dit que la consigne « ne dirige pas encore » la réécriture (`apps/worker/src/commands.ts:632-635`) |
| Couverture, Exports, Éditions, Faits | Utilisables | Pas de demande ChatGPT ; fiche et fichiers Amazon dispersés |
| Traduction | Comparaison | Anglais seulement |
| Prompts, Qualité, Mises à jour | Fonctionnent | Trop techniques |
| Réglages | Affichage | Lecture seule, commandes à taper |

Trois autres points vérifiés :
- **Console ouverte au réseau.** Elle démarre sans `--hostname`, donc écoute tout le réseau local. Imposer `127.0.0.1`.
- **Accord sur le sommaire éteint par défaut** (`packages/shared/src/schemas/launch.ts:161`), alors que le plan le rend obligatoire.
- **Langues.** `Edition` et `Chapter` portent déjà une langue libre, donc la base accepte N langues. Mais `LOCALES = ["fr","en"]` (`packages/shared/src/constants.ts:67`) et le lancement prend les deux par défaut.

**Poids JavaScript.** Estimé sur la compilation du 14/08/2026 : socle 129 Ko gz, pages de 150 à 156 Ko. Le budget Axion-IA de 75 Ko vise le site public, et le socle seul le dépasse. Critère proposé : **aucune page au-dessus de 156 Ko, CLS = 0**. LCP et INP n'ont pas été mesurés.

## 2. Console complète

**Menu** : Mes livres, Nouveau livre, Styles d'écriture, Dépenses, Réglages. Le Journal va dans chaque livre, replié sous « Détails ».

**Mes livres** (à simplifier)
- Une seule carte par livre : couverture, titre, état, phrase « À toi de jouer », dépense.
- Pastilles des langues faites. Sur un livre terminé : « + Ajouter une langue ».
- Filtres : À toi de jouer, En cours, Terminés, Anciens.

**Nouveau livre** (à refaire). Une question par écran, brouillon gardé :
1. Titre (jamais changé), sous-titre facultatif, nom d'auteur
2. Sujet et lecteur
3. Type (6)
4. Style (Williams Jullin, styles prêts, ou titre + auteur), avec « jamais cité dans le livre »
5. Histoires et faits
6. Axion-IA.com, éteint, puis place
7. Longueur et taille du papier
8. Paiement (crédits API par défaut, ou forfait Max) et plafond
9. Récapitulatif, coût estimé, « Lancer le livre »

Aucune question de langue : le livre s'écrit en français. Un nombre dans le titre donne une alerte, pas un blocage comme aujourd'hui (`app/nouveau/actions.ts:252-268`).

**Fiche d'un livre**, 6 onglets au lieu de 10 :

| Onglet | Contenu et actions | État |
|---|---|---|
| **Suivi** | 7 étapes, chapitres un par un, relectures intermédiaires et finales, dernière nouvelle, dépense sur plafond. Arrêter proprement, Reprendre | À simplifier |
| **Lire** | Texte mis en page, sommaire latéral, « Commenter ce passage », « Refaire ce chapitre », phrase de remplacement, comparaison avant/après | À simplifier |
| **Schémas** | Vignettes, agrandir, « À refaire » avec remarque | À créer (aujourd'hui liste sans action) |
| **Couverture** | Demande ChatGPT à copier avec dimensions, dépôt de l'image, vues face et dépliée, « Autre image », « Titre posé par l'outil » | Import existe, reste à créer |
| **Amazon** | Fiche à copier champ par champ, fichiers, déclaration IA, exclusivité Kindle, épreuve papier, « C'est publié, voici le lien » | À regrouper |
| **Langues** | Voir ci-dessous | À créer |

« Détails », replié : journal, résultat des contrôles (un contrôle non exécuté s'affiche « non fait »), dépense par étape.

**Les trois accords** s'affichent en tête de Suivi, sur un écran dédié :
- **Sommaire** : « Le livre en 1 minute » ; promesse et sommaire refusables séparément.
- **Début du livre** : introduction et chapitre 1.
- **Livre fini** : chaque défaut se corrige, se retire ou s'accepte avec une raison.

Boutons : « Oui, continue » et « À revoir », avec remarque obligatoire. La couverture est une pause, pas un quatrième accord.

**Onglet Langues**
- Avant la fin du livre : « Disponible quand le livre français est terminé ».
- Ensuite, le bouton **Ajouter une langue** ouvre une liste à choix multiple : nom en français, nombre de lecteurs, prix, durée, « pas encore prête » si le moteur ne la gère pas. Puis titre traduit à valider, total, plafond et « Lancer ». Utilisable des mois plus tard.
- Une ligne par langue : **pas commencée, en cours, à lire, prête, à mettre à jour**. Elle ouvre texte face au français, couverture, fiche Amazon, fichiers et dépense de cette langue.
- « À mettre à jour » apparaît quand l'empreinte du français diffère de celle qui a été traduite. Bouton « Mettre à jour », avec prix, sur les seuls chapitres changés.

**Styles d'écriture** : fusion des Personas et des profils de narration ; cartes, exemple, « Ajouter un livre modèle ».
**Dépenses** : par mois, livre, langue et compte A, B, C.
**Réglages** : auteur, paiement et plafond par défaut, taille du papier, connexion à GitHub (« Tester »), e-mail d'alerte.

**États communs**

| État | Texte et action |
|---|---|
| Vide | Une phrase et un bouton |
| Chargement | Forme grise de même taille |
| Arrêté par toi | « Rien n'est perdu. » Reprendre |
| Crédits épuisés | « Les trois comptes sont vides. Le livre est sauvegardé. » Reprendre, ou forfait Max |
| Plafond atteint | Montant dépensé, nouveau plafond à saisir |
| En panne | Cause en français, Réessayer, détail replié |
| Hors ligne | « Dernière mise à jour à 14 h 10 » ; lecture possible, actions grisées |
| Réponse envoyée | « En attente de prise en compte » jusqu'à confirmation |

**Écarté**
- Prompts, curseurs, boucles, chapitres forcés et scores par juge : incompréhensibles, sans décision utile pour Will.
- Les 7 types de mise à jour : remplacés par « Refaire ce chapitre » et « Mettre à jour la langue ».
- Le suivi en direct par WebSocket : pas de serveur à écouter.
- Un éditeur de texte complet : la correction passe par GitHub, sinon il y aurait deux versions.

## 3. Liaison console et GitHub

**Qui commande.** `livre.yml` seul. La console et le formulaire GitHub de secours sont deux portes vers lui. Les anciens livres locaux passent en lecture seule.

**Lire [S].** À chaque jalon, `livre.yml` publie un dossier de lecture distinct de la sauvegarde :
- une branche `lecture/<livre>` avec `etat.json`, les textes et les vignettes ;
- les PDF, EPUB et couvertures dans la Release.

Les tâches 3.2 et 3.3 doivent le produire.

**Écrire.** La console déclenche `livre.yml`. Questionnaire et réponses partent dans un seul champ JSON, avec identifiant et empreinte du texte lu, lu comme variable et jamais inséré dans un script. GitHub accepte 25 champs au plus et rend l'identifiant du passage **[V]**. Taille maximale du champ à vérifier avant de coder.

**Clés.**
- Jeton GitHub limité à ce dépôt, lu par le serveur local de la console, jamais envoyé au navigateur.
- Droits **[V]** : Actions en écriture pour lancer et annuler, Contents en lecture.
- L'envoi de l'image demande probablement Contents en écriture **[S]**. Dans ce cas, protéger `main` et ne pas donner le droit Workflows.
- Les clés Anthropic restent dans les secrets GitHub.

**Limite d'appels.** 5 000 par heure pour tous les PC. Lecture à l'ouverture et sur « Actualiser », puis toutes les 60 s au plus si la page est visible et qu'un livre tourne. Une réponse « inchangé » (ETag) ne compte pas **[V]**.

**Hors ligne.** Copie locale de la dernière lecture.

**Conflits avec le plan**
1. **File d'attente.** Par défaut, GitHub **annule** le passage en attente quand un autre arrive **[V]** : une réponse de Will pourrait disparaître. Mettre `queue: max` (100 en attente, incompatible avec `cancel-in-progress`) **[V]**. À écrire dans 3.1.
2. **Langues en parallèle.** Une base par livre : deux passages simultanés écraseraient leurs sauvegardes. Un seul passage par livre, qui traite plusieurs langues à l'intérieur.
3. **Langue ajoutée des mois plus tard.** La sauvegarde tournante garde 3 versions. Il faut une **sauvegarde finale conservée** à « livre terminé » (3.2).
4. **« Ni Studio ni Docker »** (`moteur.md`) : compatible si la console s'ouvre sans Docker.
5. **Migration 2.1.** Y ajouter la langue sur `LlmCall` et l'empreinte du français sur `Edition`. Changer le défaut `["fr","en"]` en `["fr"]`.
6. **PR #3** : retirer le bandeau « Studio gelé ».

## 4. Tâches

La 3.8 (poids 5) ne suffit pas. Total proposé : **28, soit 23 de plus**. Il faut le dire à Will.

| Tâche | Poids | Dépend de | Fichiers | Fini quand |
|---|---|---|---|---|
| **3.8a** Contrat `etat.json`, commandes, 12 livres d'exemple | 2 | Aucune | `packages/shared/src/console/` | Chaque état a son exemple valide ; version inconnue refusée proprement |
| **3.8b** Source GitHub, cache, jeton | 3 | a, audit sécurité | `lib/source/` | Tests 200, 304, 401, 403, hors ligne ; jeton absent du JavaScript livré |
| **3.8c** Menu, états communs, démarrage léger sur 127.0.0.1 | 2 | a, maquette | `lib/navigation.ts`, `components/`, `app/layout.tsx`, `package.json` | S'ouvre sans Docker, injoignable depuis un autre appareil |
| **3.8d** Écrans du questionnaire | 3 | a, c ; branchement : 4a.1 | `app/nouveau/` | Brouillon gardé ; double clic = un seul lancement |
| **3.8e** Mes livres, Suivi, accords | 3 | a, c ; branchement : 3.3, 3.4, 4b.2 | `app/page.tsx`, `app/livre/[id]/suivi/` | Empreinte périmée refusée ; tous les états affichés |
| **3.8f** Lire et commenter | 3 | a, c ; branchement : 3.5, 4b.3 | `app/livre/[id]/lire/` | Aucune balise visible ; commentaire lié au bon passage |
| **3.8g** Schémas, Couverture | 2 | a, c ; branchement : 6.2, 7.1 | `schemas/`, `couverture/` | Mauvaise image refusée avec raison claire |
| **3.8h** Amazon | 2 | a, c ; branchement : 6.3, 6.6, 6.7 | `amazon/` | Chaque champ se copie ; fichiers téléchargés |
| **3.8i** Dépenses, Réglages, Styles | 2 | a, c ; branchement : 2.4, 4a.3 | `app/depenses/`, `reglages/`, `styles/` | Totaux égaux à ceux du moteur |
| **3.8j** Langues | 3 | a, c ; branchement : moteur multilingue | `langues/` | 5 états ; plusieurs langues ajoutées ; prix affiché avant |
| **3.8k** Anciens livres en lecture seule | 2 | a, b | `lib/source/local.ts` | Aucune écriture possible ; base éteinte = message simple |
| **3.8l** Parcours complet simulé, poids, accessibilité | 1 | Toutes, 3.7 | `tests/` | Parcours vert en CI, poids par page relevé avant/après |

**Ordre** : a ; puis b et c ensemble ; puis d à j **en parallèle** sur les exemples de 3.8a ; puis les branchements. Un seul auteur pour `lib/navigation.ts`, `components/onglets.tsx` et `components/ui.tsx` (3.8c).

**Sans doublon** :
- 3.3 garde `livre.yml`, le formulaire GitHub et l'e-mail.
- 4a.1 garde règles et schéma du questionnaire.
- 3.5, 4b.2 et 4b.3 gardent l'effet des réponses.
- 2.4 garde le calcul des dépenses, 7.1 celui de la couverture.
- 3.8 ne fait que les écrans et la lecture.

Seule 3.8a peut partir avant l'accord sur la maquette.

## 5. Maquette (`docs/chantiers/2026-12-19/maquette/ecran.html`)

1. **Menu** : remplacer Journal par Dépenses. En bas : « Connecté, mis à jour à 14 h 10 » et Actualiser.
2. **Mes livres** : 5 cartes : en cours, à toi de jouer, crédits épuisés, terminé avec pastilles FR et EN et « + Ajouter une langue », ancien. Filtres au-dessus. Ajouter l'écran vide.
3. **Nouveau livre** : passer de 8 à 9 étapes. Ajouter sous-titre, auteur, longueur, paiement, plafond, coût estimé. Récapitulatif avec « Modifier » par ligne.
4. **Suivi** : bandeau « À toi de jouer », 7 étapes, grille des chapitres (à écrire, en écriture, en relecture, prêt, à revoir), jauge de dépense, Arrêter.
5. **Accord** : 3 variantes, texte à gauche, boutons fixes à droite.
6. **Lire** : chapitres à gauche, page au centre, commentaires à droite. Une phrase sélectionnée ouvre « Commenter » ou « Remplacer par ».
7. **Schémas** : grille de vignettes, agrandissement.
8. **Couverture** : 3 blocs numérotés : copier la demande, déposer l'image, vérifier face, dos et tranche.
9. **Amazon** : champs avec « Copier », fichiers, liste à cocher, lien de publication.
10. **Langues** : 3 vues : verrouillée ; liste avec les 5 états ; fenêtre d'ajout avec anglais et norvégien cochés, titres, prix, durée, total. Plus la fiche d'une langue, français en face.
11. **Dépenses** : total du mois, barres par livre, détail par langue.
12. **Réglages** : vrais champs, pas une liste.
13. **États** : une planche avec plafond atteint, panne, hors ligne, réponse en attente.

Prix et durées de la maquette : marqués « exemple ».

## 6. Risques et questions

**Risques**
- Écrans finis avant le moteur : un bouton non branché reste masqué, jamais factice.
- Remarques sans effet tant que 3.5 n'est pas faite : ne pas ouvrir « À revoir » avant.
- Format `etat.json` qui change : numéro de version obligatoire.
- Anciens livres encore dépendants de Docker.

**Questions pour Will**
1. La maquette révisée te convient-elle ? (Bloque 3.8c à 3.8j.)
2. Acceptes-tu de créer une fois la clé d'accès GitHub de la console ? Conseil : oui, avec guide pas à pas.
3. Pour chaque langue, l'outil propose un titre traduit et tu le valides : d'accord ? Conseil : oui.
4. Pour une langue que tu ne lis pas, un compte rendu des relecteurs, avec le français en face, suffit-il pour dire « prête » ? Conseil : oui, plus un lecteur natif si le livre compte beaucoup.
5. Les anciens livres : les copier une fois pour les lire sans Docker ? Conseil : oui, sans rien effacer.
6. Plafond par défaut de 60 $ pour le livre français, et un plafond séparé par langue ? Conseil : oui.

## Ajout du 19/12 au soir

- Page « Auteurs » dans le menu (demande de Will) : voir `AUTEUR.md`. `etat.json` porte le nom d'auteur et la version de sa fiche.
