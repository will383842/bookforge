# Consignes des écrans de la console (3.8d à 3.8k)

Décisions : `CONSOLE.md` §2 (contenu des écrans) et §4 (tâches). Dessin : `maquette/ecran.html`, `ecrans.js`, `style.css`. Ce fichier fixe ce qui est commun et le périmètre de chaque tâche. En cas d'écart, `CORRECTIONS.md` l'emporte, puis ce fichier.

## Cadre commun

1. Branche de départ : `origin/claude/tache-3-8c-coque-console` si la PR 16 n'est pas fusionnée, sinon `origin/lot-1-clarte`. Les tâches e à k fusionnent aussi dans leur branche `origin/claude/tache-3-8b-source-github` tant qu'elle n'est pas fusionnée. PR en brouillon vers `lot-1-clarte`.
2. Lis avant d'écrire : le guide concerné dans `node_modules/next/dist/docs/`, `components/ui.tsx`, `components/ui-interactif.tsx`, `components/etats.ts`, `lib/navigation.ts`, `packages/shared/src/console/{etat,commandes}.ts` et ses exemples.
3. N'ajoute pas de composant dans `ui.tsx` : un composant manquant reste dans le dossier de l'écran. `lib/navigation.ts` et `components/onglets.tsx` : seule la valeur `disponible` de TON écran peut changer.
4. Données GitHub : seulement par `SourceLivres` (`lib/source/`), côté serveur. Commandes : seulement par `envoyerCommande` de `lib/source/actions.ts`. Aucun appel direct à GitHub, aucun jeton dans l'écran. En test : source factice construite sur les exemples partagés, choisie par `BOOKFORGE_CONSOLE_SOURCE=exemples`, refusée si `NODE_ENV=production` sauf si `BOOKFORGE_E2E=1`.
5. Cette source factice est livrée par 3.8e dans `lib/source-exemples/`. Les autres tâches qui partent en même temps l'importent si elle existe, sinon elles passent les exemples en propriété à leurs composants. Elles ne créent pas une seconde source.
6. Anciens livres (base locale) : identifiant `cuid`, écrans actuels gardés. Un livre GitHub et un ancien livre ne se mélangent jamais dans un même écran : la page choisit d'après l'origine, puis délègue.
7. Une commande envoyée n'est PAS un résultat. L'écran montre « En attente de prise en compte », puis lit `commandesTraitees` : acceptée, ou refusée avec la raison. Jamais de « c'est fait » avant.
8. Chaque accord, remarque ou reprise porte l'empreinte affichée à l'écran. Empreinte périmée : message `EmpreintePerimee`, texte saisi gardé.
9. Identifiant d'une commande créé une seule fois par intention : double clic et nouvel essai ne créent pas deux commandes.
10. Bouton dont l'effet n'existe pas encore : masqué. Jamais un bouton factice.
11. États obligatoires : chargement, vide, hors ligne, lecture impossible, donnée ancienne avec sa date. Aucune erreur brute affichée : ni chemin, ni hôte, ni message technique.
12. Textes en français simple, tutoiement, 14 px au moins. Montants : `formaterDollars`. Une valeur inconnue s'affiche « non mesuré », jamais 0. Un contrôle non exécuté s'affiche « non fait ».
13. Charte seule, aucun bleu. Clavier complet, focus visible, étiquettes, contraste AA, 390 px sans défilement horizontal.
14. Texte d'un livre : toujours affiché comme du texte. Aucun `dangerouslySetInnerHTML` hors d'un rendu Markdown qui échappe le HTML. Liens `https:` seulement.
15. Tests avant le code : vitest pour la logique, un fichier Playwright par écran dans `tests/e2e-ui/`. Chaque parcours vérifie aussi l'absence d'erreur dans la console du navigateur. Captures à 1 280 et 390 px relues avant la livraison.

## 3.8d : Nouveau livre

Branche `claude/tache-3-8d-nouveau-livre`. Fichiers : `apps/studio/src/app/nouveau/**`, `apps/studio/src/lib/nouveau/**`, `tests/e2e-ui/nouveau-livre.spec.ts`. Fusionne `origin/claude/tache-3-8m-auteurs` dans ta branche pour `lib/depot-local.ts` et `lib/auteurs/`, sans les modifier.

1. Neuf écrans, une question par écran, dans l'ordre de `CONSOLE.md`. Barre d'avancement, Retour, Continuer. Aucune question de langue : le livre naît en français.
2. Titre gardé au caractère près. Titre peu clair ou avec un nombre : conseil sous le champ, jamais un blocage ni une réécriture.
3. Nom d'auteur choisi parmi les fiches de la page Auteurs, ou saisi ; lien « Compléter la fiche ».
4. Types et styles lus dans les registres partagés, pas recopiés. Style « d'après un livre » : avertissement « ni l'auteur ni le livre ne seront cités ».
5. Axion-IA.com éteint par défaut ; allumé, la place se choisit.
6. Histoires vraies : texte libre, jamais obligatoire. Vide : dire que le livre n'inventera pas de souvenir.
7. Brouillon enregistré à chaque réponse par `depot-local`, repris après fermeture, plusieurs brouillons possibles, suppression confirmée.
8. Récapitulatif : chaque réponse modifiable, coût estimé marqué « estimation », plafond. « Lancer le livre » produit une commande `lancer` validée par `commandeSchema`.
9. Tant que `lib/source/actions.ts` ou `livre.yml` n'existe pas : bouton Lancer absent, remplacé par « Ton livre est prêt. Le lancement n'est pas encore branché. »
10. L'ancien formulaire reste joignable pour les anciens livres tant que 3.8k ne l'a pas fermé.

Preuves : parcours complet à la souris et au clavier ; fermeture au milieu puis reprise ; commande produite identique aux réponses ; texte trop long nommé avec son dépassement.

## 3.8e : Mes livres, Suivi et les trois accords

Branche `claude/tache-3-8e-suivi`. Fichiers : `app/page.tsx`, `app/livre/[id]/page.tsx`, `app/livre/[id]/layout.tsx`, `app/livre/[id]/suivi/**`, `app/livre/[id]/accord/**`, `lib/source-exemples/**`, `lib/livres/**`, `tests/e2e-ui/{mes-livres,suivi,accords}.spec.ts`.

1. Mes livres : cartes, filtres, phrase d'état, dépense, langues faites, entrée « Anciens livres ». Un livre illisible montre une carte d'erreur, les autres restent.
2. Suivi : sept étapes, chapitres, contrôles, dernière nouvelle datée, dépense sur plafond. Actualisation douce, arrêtée quand l'onglet est caché, sans sondage serré.
3. Arrêter proprement, Reprendre, changer le plafond, avec confirmation. Arrêt en attente : le dire, et dire que l'étape en cours se termine.
4. Accord Sommaire : promesse et sommaire refusables séparément. Accord Début : introduction et chapitre 1 lisibles en entier. Livre fini : chaque défaut corrigé, retiré ou accepté avec une raison ; un défaut sans décision bloque « Oui, continue ».
5. « À revoir » exige une remarque. Remarque gardée localement si l'envoi échoue.
6. « Détails » replié : journal, contrôles, dépense par étape.

Preuves : chaque exemple partagé s'affiche ; empreinte périmée refusée ; double clic = une commande ; refus du moteur affiché avec sa raison.

## 3.8f : Lire et commenter

Branche `claude/tache-3-8f-lire`. Fichiers : `app/livre/[id]/lire/**`, `lib/lecture/**`, `tests/e2e-ui/lire.spec.ts`.

1. Sommaire latéral, un chapitre à la fois, mise en page confortable, chapitre suivant et précédent.
2. Rendu Markdown sûr, schémas à leur place, aucune balise ni marqueur du moteur visible.
3. Sélection d'un passage, à la souris ou au clavier, puis « Commenter ce passage ». La commande porte le passage exact et l'empreinte du chapitre. Passage répété dans le chapitre : demander d'élargir la sélection.
4. « Refaire ce chapitre » avec remarque ; « Remplacer la phrase » avec avant et après visibles.
5. Comparaison avant/après si deux versions sont disponibles, sinon absente.

Preuves : HTML hostile affiché comme du texte ; passage avec accents et guillemets transmis sans perte ; chapitre non écrit = état vide.

## 3.8g : Schémas et Couverture

Branche `claude/tache-3-8g-schemas-couverture`. Fichiers : `app/livre/[id]/schemas/**`, `app/livre/[id]/couverture/**`, `lib/couverture-console/**`, `tests/e2e-ui/{schemas,couverture}.spec.ts`.

1. Vignettes, agrandissement, vue noir et blanc comme à l'impression, « À refaire » avec remarque.
2. SVG affiché par `<img>`, jamais inséré dans la page.
3. Couverture : demande à copier pour ChatGPT avec dimensions, dépôt de l'image, vues face et dépliée.
4. Image refusée avec une raison claire : format vérifié par les premiers octets, dimensions, proportions, poids. JPEG et PNG seulement.
5. Arbitrage : l'image est contrôlée et gardée sur le PC par `depot-local`. Son envoi sur GitHub demande un droit d'écriture sur le code : il n'est PAS fait ici. Écran : « Image gardée sur ce PC. L'envoi au livre n'est pas encore branché. »
6. Ne casse pas l'import de couverture des anciens livres.

Preuves : faux PNG, image trop petite, mauvaise proportion, 12 Mo acceptés ; copie de la demande exacte.

## 3.8h : Amazon

Branche `claude/tache-3-8h-amazon`. Fichiers : `app/livre/[id]/amazon/**`, `lib/amazon-console/**`, `tests/e2e-ui/amazon.spec.ts`.

1. Chaque champ dans l'ordre du formulaire d'Amazon, avec Copier, nombre de caractères et limite. Limite non confirmée dans les documents du dépôt : « à confirmer ».
2. Fichiers à déposer, avec téléchargement et empreinte.
3. Déclaration IA, exclusivité Kindle et épreuve papier : expliquées, cochées par Will seulement. Rien n'est coché d'avance.
4. « C'est publié, voici le lien » : `https:` et domaine Amazon seulement.
5. La console ne publie rien elle-même : le dire.

Preuves : copie au caractère près ; lien `javascript:`, `http:` et faux domaine refusés ; fiche absente = état vide.

## 3.8i : Dépenses, Réglages, Styles

Branche `claude/tache-3-8i-depenses-reglages-styles`. Fichiers : `app/depenses/**`, `app/reglages/**`, `app/styles/**`, `lib/depenses/**`, `lib/reglages-console/**`, `tests/e2e-ui/{depenses,reglages,styles}.spec.ts`.

1. Dépenses : par mois, livre, langue et compte A, B, C. Sommes en centimes entiers. Une répartition par mois que l'état ne donne pas est marquée « non mesuré ».
2. Réglages : auteur, paiement, plafond, papier par défaut, gardés par `depot-local`. Connexion GitHub : bouton Tester et date d'expiration. Aucun champ pour coller une clé : la commande du terminal est indiquée.
3. Styles : cartes lues dans le registre partagé, exemple court écrit pour l'outil. Aucun extrait de livre protégé. « Ajouter un livre modèle » masqué tant que le moteur ne sait pas le lire.

Preuves : totaux égaux à la somme des livres ; livre illisible signalé comme manquant dans le total ; aucun secret dans la page.

## 3.8j : Langues

Branche `claude/tache-3-8j-langues`. Fichiers : `app/livre/[id]/langues/**`, `lib/langues-console/**`, `tests/e2e-ui/langues.spec.ts`. Registre : `packages/shared/src/langues.ts` (tâche L1), lu et jamais recopié ; fusionne `origin/claude/tache-L1-langues` si elle n'est pas fusionnée.

1. Livre français non terminé : « Disponible quand le livre français est terminé ».
2. Choix multiple parmi les langues du registre ; « pas encore prête » non sélectionnable.
3. Titre traduit à valider par Will, plafond par langue (20 $ par défaut), total, puis Lancer. Aucune langue ne part seule.
4. Cinq états. « À mettre à jour » : empreinte différente, prix ou « non mesuré ».
5. Possible des mois après : aucun état n'expire.

Preuves : deux langues puis une troisième plus tard ; doublon refusé ; coût inconnu jamais affiché 0.

## 3.8k : Anciens livres en lecture seule

Branche `claude/tache-3-8k-anciens-livres`. Part après 3.8d et 3.8e. Fichiers : `lib/source/local.ts`, `app/anciens/**`, retrait des actions de lancement de `app/run/**` et `app/livre/[id]/actions.ts`, tests associés.

1. Lecture seule de la base locale. Base éteinte : message simple, le reste de la console marche.
2. Ferme l'ancien chemin de lancement sans anti-doublon. Aucune donnée supprimée.
3. Fichiers déjà exportés toujours téléchargeables.

Preuves : base éteinte, base vide, livre ancien complet ; aucune écriture en base pendant tout le parcours.
