# Consignes de codage, quatrième vague

Cadre commun : celui en tête de `CONSIGNES-VAGUE-2.md`. La maquette de la console et les quatre schémas sont tenus pour validés (autopilot demandé par Will le 19/12). Commite et pousse à chaque étape. PR en BROUILLON. Aucun appel payant. Ne touche qu'aux fichiers autorisés : d'autres tâches avancent en même temps. Si un fichier interdit doit changer, ne le change pas et dis-le dans le compte rendu. Ne dis jamais « fait » pour une chose non vérifiée.

Écrans : `maquette/` fait foi (`ecrans.js`, `style.css`, `donnees.js`). Menu à gauche, aucun bleu (aucune teinte entre 170° et 260°), tutoiement, textes d'au moins 14 px, contrastes d'au moins 4,5, utilisable au clavier et en 390 px de large sans défilement horizontal. Un bouton dont l'action n'est pas branchée est masqué, jamais factice. Aucune donnée d'exemple présentée comme un vrai livre.

## Correction de la tâche 1.5 (PR 11)

Branche existante : `claude/tache-1-5-outil-essai`, à mettre à jour avec `origin/lot-1-clarte`. Fichiers autorisés : ceux déjà modifiés par la PR.

1. Plafond, bloquant. `commands/essai.ts` ajoute une seule estimation par appel, alors que `runJudge` peut faire deux essais et la passerelle deux passages de schéma, avec trois tentatives réseau chacun. Avant chaque appel : refuser si la dépense connue plus le PIRE CAS dépasse le plafond. Après l'appel : remplacer par la mesure réelle (`usage`) ; si elle n'est pas disponible, garder le pire cas et l'afficher « estimé ».
2. Estimation, bloquant. Calculer l'entrée sur la consigne réellement compilée, pas sur « texte + 6000 ». Borner la sortie par le maximum réellement demandé. Borner l'effort comme le worker (`apps/worker/src/tribunal.ts`, vers les lignes 880-935).
3. Test exigé : un faux appel qui coûte plus que prévu arrête l'essai avant l'appel suivant, et la dépense affichée contient ce coût.
4. W3 reçoit des variables inventées. Faire passer les juges d'abord et lui donner leurs vrais verdicts ; ce qui ne peut pas être fourni est écrit dans le rapport.
5. Un échec simple n'est plus annoncé comme « plafond atteint » ; un quota épuisé chez un juge arrête la boucle avec la bonne raison.
6. Test : sans `--reel`, la passerelle réelle n'est jamais créée. En simulé, le rapport dit « simulé, rien n'est prouvé », jamais « réussi ».
7. `controleInspiration` compare des mots entiers. Un nom de fichier `..` donne un message clair. Un plafond infini, nul, négatif ou non numérique est refusé aussi par la fonction, pas seulement par la ligne de commande.

## Tâche 3.8c : coque de la console

Branche : `claude/tache-3-8c-coque-console`. À lire : `CONSOLE.md` § 1, 2 et 4, `maquette/style.css`, `maquette/ecrans.js` (fonctions `etats` et `dessine`), `apps/studio/src`.

Fichiers autorisés : `apps/studio/src/app/{layout.tsx,globals.css}`, `apps/studio/src/components/**`, `apps/studio/src/lib/navigation.ts` et son test, `apps/studio/package.json` (scripts seulement), tests d'interface existants quand un libellé change, `tests/e2e-ui/coque.spec.ts` (nouveau). INTERDIT : `app/auteurs/**`, `app/personas/**`, `lib/source/**`.

1. Jetons de couleur de la charte dans `globals.css` : fond `#faf8f3`, sable `#f0e9da`, menu mocha `#2a2520`, action brique `#b23f16` et survol `#8c3010`, corail `#eb8560`, texte `#1a1815`, or `#e5a419`, vert `#1c5b38` sur `#d9ecdf`, prune `#8c1d5e` sur `#f6dcea`. Garder les noms de jetons existants pour que les anciens écrans suivent. Police Manrope, accent Fraunces italique, polices servies par l'application : copier celles de `maquette/polices/` si les deux s'y trouvent, aucun appel à un service externe à l'ouverture.
2. Menu à gauche : Mes livres, Nouveau livre, Styles, Auteurs, Dépenses, Réglages. Une entrée dont la page n'existe pas encore est masquée par un champ `disponible` dans `navigation.ts`. Journal et anciens écrans restent joignables depuis Réglages. Sur téléphone : menu ouvrable par un bouton, fermé par Échap, focus rendu au bouton.
3. Onglets d'un livre : Suivi, Lire, Schémas, Couverture, Amazon, Langues, avec le même champ `disponible` ; les onglets actuels restent pour les anciens livres.
4. Composants communs dans `components/ui.tsx`, sans casser l'existant : bouton, carte, étiquette d'état, barre d'avancement accessible, appel à agir, état vide, chargement, erreur avec « Réessayer », hors ligne, empreinte périmée (« Ce texte a changé, relis-le »), fenêtre de confirmation, message bref. Un composant par état de `CONSOLE.md` § 2.
5. `dev` et `start` écoutent sur `127.0.0.1` seulement. La coque s'affiche même quand PostgreSQL et Redis sont arrêtés : le témoin de santé devient un message simple, jamais une page blanche.

Tests : navigation (section active, entrées masquées), coque ouverte sans base, 390 px sans débordement, clavier, aucune teinte interdite dans `globals.css` et `components/`.

## Tâche 3.8m : page « Auteurs »

Branche : `claude/tache-3-8m-auteurs`. À lire : `AUTEUR.md`, `maquette/ecrans.js` (`auteurs`, `auteur`, `apA`), `apps/studio/src/app/personas`, `lib/personas.ts`. Utilise les composants présents de `components/ui.tsx` sans les modifier ; un composant manquant reste local à `app/auteurs/`.

Fichiers autorisés : `apps/studio/src/app/auteurs/**`, `apps/studio/src/lib/auteurs/**`, `apps/studio/src/lib/depot-local.ts` et son test, `tests/e2e-ui/auteurs.spec.ts`.

1. `depot-local.ts`, côté serveur seulement : lecture et écriture de fichiers JSON validés par Zod dans `%LOCALAPPDATA%\BookForge\console\` (repli : dossier de données de l'utilisateur ; variable `BOOKFORGE_CONSOLE_DIR` pour les tests). Écriture par fichier temporaire puis renommage ; copie précédente gardée en `.bak` ; un fichier illisible n'est jamais écrasé, il est mis de côté et signalé. Identifiants validés par une liste de caractères, aucune traversée de dossier.
2. Fiche : nom obligatoire, parcours, créations, moments marquants et échecs, pourquoi j'écris, site, profils, photo, texte en vrac, numéro de version. Chaque enregistrement changé augmente la version. Deux onglets ouverts : la version périmée est refusée avec un message et le texte saisi n'est pas perdu.
3. Liste, « Nouvel auteur », enregistrement automatique (800 ms après la frappe, état visible), archivage au lieu de suppression.
4. Aperçu des trois textes (dos, fin de livre, Amazon) par découpage simple des phrases saisies, sans modèle et sans fait ajouté. Vide = « Rien à afficher pour l'instant ».
5. Photo : JPEG ou PNG vérifié par ses premiers octets, 10 Mo au plus, métadonnées retirées (`sharp` s'il est déjà dans le dépôt). SVG refusé. Case « c'est bien ma photo » ; texte : jamais la photo d'une autre personne ni un visage fabriqué.
6. Bouton « Reprendre mes anciennes fiches » : lit `AuthorPersona` si la base répond, sans jamais l'écrire ; base éteinte = message simple.

Tests : écriture coupée, fichier abîmé, version périmée, faux JPEG, chemin `..`, parcours complet dans le navigateur sans base.

## Tâche 6.2, partie A : quatre modèles de schémas

Branche : `claude/tache-6-2a-modeles-schemas`. À lire : `fabrication.md` (4A, vers les lignes 54 à 60, et 91), `maquette/schemas.html`, `packages/visuals/src/{fallback,color,typo-schema,browser,weight}.ts`.

Fichiers autorisés : `packages/visuals/src/modeles/**` (nouveau), une ligne d'export dans `packages/visuals/src/index.ts`, `packages/shared/src/schemas/schema-modele.ts` et son test, une ligne d'export dans `packages/shared/src/schemas/index.ts`. INTERDIT : `apps/worker/**`, `packages/prompts/**` (partie B).

1. Schéma Zod strict, union par `modele` : `comparaison`, `etapes`, `arbre`, `liste`. Titre, message en une phrase, textes séparés du dessin (un identifiant par texte, pour la traduction), texte alternatif, légende. Bornes : 2 colonnes et 5 lignes ; 3 à 6 étapes ; 3 questions au plus ; 3 à 7 cases. Longueurs maximales par texte.
2. `dessiner(donnees, { largeurMm, hauteurMaxMm, mode })`, `mode` = `imprime` (noir et gris) ou `ebook` (couleurs de la charte). Rend un SVG autonome, sans script, sans police distante, sans `foreignObject`, tout texte échappé. Hauteur limitée à une demi-page ; corps imprimé d'au moins 8 points. Même entrée = même sortie, octet pour octet.
3. Coupure des lignes sur la largeur réelle des polices embarquées. Un texte trop long n'est jamais tronqué ni rétréci sous le minimum : erreur nommant le texte et le nombre de caractères à retirer.
4. `controlerSchema(svg)` mesure dans le navigateur : aucun chevauchement de textes, aucun texte hors de sa boîte, aucun trait qui traverse un texte.

Tests : cas courts, longs, accents, mots de 25 caractères, norvégien et allemand, formats 5×8, 5,5×8,5 et 6×9 ; 0 chevauchement ; lisible en noir et blanc ; balise dans un texte affichée comme du texte ; contrôle qui rougit sur un SVG volontairement cassé.

## Tâche 6.3 : formats du livre et début allégé

Branche : `claude/tache-6-3-formats`, partie de `origin/claude/tache-2-1-reglages-base` (PR vers `lot-1-clarte`). À lire : `fabrication.md` (4B et formats, lignes 22, 40 à 53, 82, 106), `PLAN.md` (6.3), `packages/fabrication/src/{kdp-specs.ts,print/pdf.ts}`, `packages/fabrication/themes/print.css`, `packages/visuals/src/cover/geometry.ts`.

Fichiers autorisés : `packages/fabrication/**`, `packages/visuals/src/cover/geometry.ts` et ses tests, `apps/worker/src/fabrication.ts` et ses tests. INTERDIT : `context.ts`, `execute.ts`, `commands.ts`, `visuals.ts`, schéma Prisma.

1. Trois formats, depuis `Book.trimFormat` : 5×8, 5,5×8,5, 6×9 pouces. Une seule table partagée pour page, marges, gouttière, couverture et dos. Valeur absente (anciens livres) : rendu actuel inchangé, prouvé par un test. Valeur inconnue : refus clair.
2. Gouttière selon le nombre de pages, palier de plus de 700 pages à 0,875 pouce. Le nombre de pages peut changer la gouttière, donc le nombre de pages : boucle bornée, refus si elle ne se stabilise pas.
3. Corps et interligne adaptés au format, lecture confortable ; pas de titre seul en bas de page, ni veuve, ni orpheline.
4. Début allégé pour les nouveaux livres : titre, page légale, sommaire, puis le premier chapitre. Dédicace, préface et autres pièces seulement si elles ont un contenu utile ; le reste passe à la fin. Le lecteur arrive au texte en 6 pages au plus.
5. Vérifie les règles Amazon dans les documents du dossier ; ce qui n'y est pas confirmé est marqué « à confirmer », pas inventé.

Tests : taille réelle de chaque page pour les trois formats, marges et gouttière mesurées, ancien livre inchangé, paliers de gouttière aux bornes exactes.

## Tâche L1 : registre des langues

Branche : `claude/tache-L1-langues`, partie de `origin/claude/tache-2-1-reglages-base` (PR vers `lot-1-clarte`). À lire : `LANGUES.md`, `packages/shared/src/pivot/typographie.ts`, les usages de `locales`, `"fr"` et `"en"` dans `packages/` et `apps/worker`.

Fichiers autorisés : `packages/shared/src/langues.ts` et son test, une ligne d'export, `packages/shared/src/pivot/typographie.ts` et ses tests. INTERDIT : `packages/shared/src/config.ts`, `apps/**`, `packages/prompts/**`, schéma Prisma.

1. Registre typé : code BCP 47, nom français, nom dans la langue, sens d'écriture, règles de typographie (guillemets, espaces avant la ponctuation, tiret de dialogue, séparateurs de nombres, capitales des titres), libellés fixes du livre (sommaire, chapitre, à propos de l'auteur, sources, résumé), allongement habituel du texte, supports Amazon et état de preuve (`vérifié` avec source et date, sinon `à confirmer`).
2. Entrées : français, anglais, allemand, espagnol, italien, néerlandais, portugais du Brésil, norvégien (ebook seulement).
3. Langue valide mais absente du registre : réponse typée « règles à préparer », jamais les règles anglaises par défaut et jamais une exception brute.
4. `typographie.ts` lit le registre. Sortie française et anglaise identique à aujourd'hui, prouvée par des tests écrits AVANT le changement.
5. La langue par défaut de `config.ts` est traitée par la correction 2.1 : n'y touche pas. Liste dans le compte rendu les écrans et tests d'interface qui supposent encore le français et l'anglais, sans les toucher.

Tests : huit entrées complètes, codes uniques, libellés non vides, langue inconnue, français et anglais inchangés.

## Correction de la tâche 2.1 (PR 12)

Branche existante : `claude/tache-2-1-reglages-base`, à mettre à jour avec `origin/lot-1-clarte`. La migration `20261219220000_reglages_du_livre` n'est appliquée nulle part : complète-la, n'en crée pas une deuxième. Fichiers autorisés en plus de ceux de la PR : `packages/shared/src/config.ts` et son test, `apps/studio/src/app/nouveau/` (défaut de langue seulement), `tests/e2e-ui/parcours.spec.ts` (attendu de langue seulement), `scripts/creer-livre.ts`, `docs/04-BASE-DE-DONNEES.md`, `docs/10-MOULES-PERSONAS-OPTIONS.md`, `.github/workflows/gate.yml` (liste des tests à ne pas ignorer seulement).

1. Argent, bloquant. `LlmCall.costUsd` passe en `Decimal(18,9)`. `journal.ts` accepte une chaîne décimale ou exponentielle, l'arrondit VERS LE HAUT à 9 décimales en décimal exact, sans flottant. Une valeur invalide, négative ou trop grande n'est pas effacée en silence : montant nul ET avertissement explicite sans contenu privé. Tests : `0`, `0.000123`, `0.0004948`, `0.1234567`, `0.0000004`, `1e-7`, `0.0000000001`, `1000000`, négatif, texte.
2. Dans la même migration, colonnes nulles : `LlmCall.reservedUsd Decimal(18,9)` (réserve distincte de la mesure) ; `cacheWriteTokens` et `cacheReadTokens` à la place de `cacheTokens` ; `Edition.sourceFingerprint` (empreinte du français traduit). `PipelineRun.maxCostUsd` ne change pas. Le journal sait écrire les nouveaux champs ; le calcul et la réserve restent à la tâche 2.4.
3. Langue par défaut, bloquant. `config.ts` et la console créent un livre en français seul ; l'anglais n'est plus coché d'avance. Un choix explicite français et anglais reste accepté. Adapte les deux tests qui figent l'ancien défaut. Une configuration déjà enregistrée avec `fr,en` n'est pas réécrite : dis-le dans le compte rendu.
4. `language` du journal : code BCP 47 strict ; `sk-ant-api03-ABC` est refusé, avec un test. Entiers de jetons limités à ce que la base accepte.
5. Bref : caractère NUL refusé avec un message clair ; biographie vide refusée ; `origine` limitée à `BRIEF_ORIGINES`, précision libre dans un champ séparé et facultatif.
6. Test : supprimer un livre qui a une édition traduite reliée à sa source. La base `_ancien` créée par le test est supprimée à la fin. Le nouveau test de base figure dans la garde de `gate.yml`.
7. Quand le contrôle léger est vert, lance le contrôle complet à la main (`gh workflow run gate.yml --ref claude/tache-2-1-reglages-base`) et corrige jusqu'au vert, en gardant la PR en brouillon.

## Reprises de la tâche 3.8a : contrat de la console

Branche : `claude/tache-3-8a-reprises`. Fichiers autorisés : `packages/shared/src/console/**` seulement.

1. Argent : `mettre_langue_a_jour` est refusée avec une raison claire si la langue est « en cours », ou déjà à jour pour la même empreinte du français (`lire.ts`, vers les lignes 79-88).
2. Langue « pas commencée » : empreinte et dépense nulles. Langue « prête » : avancement à 100 (`etat.ts`, vers 361-364).
3. `causePanne` refuse aussi le retour chariot et les autres caractères de contrôle (`etat.ts`, vers 257-263).
4. `accordAttendu` n'est non nul que si l'état est « à toi de jouer », et l'inverse (`etat.ts`, vers 272).
5. `commandes.ts` : une valeur par défaut n'est écrite qu'à un seul endroit. Une adresse de publication qui porte un identifiant, un mot de passe ou un jeton dans sa requête est refusée.

Un test par règle, rouge avant la correction. Les exemples existants restent valides.

Ajouts demandés par l'audit de sécurité (`CONSIGNE-3-8B.md`, point F), dans la même branche :

6. `etat.json` : ajouter `commandesTraitees` (identifiant de la commande, résultat, raison en cas de refus, date), liste bornée aux 200 dernières, identifiants uniques. Sans elle, la console ne peut pas prouver qu'une commande a été prise en compte.
7. `fichiersPublies` : ajouter l'empreinte SHA-256 de chaque fichier.
8. `lancer` : la commande entière, une fois écrite en JSON, ne dépasse pas 60 000 caractères. Au-delà, refus avec une phrase simple : « raccourcis tes histoires ».

## Sécurité locale : ports et suivi en direct

Branche : `claude/tache-securite-locale`, depuis `origin/lot-1-clarte`. Fichiers autorisés : `docker-compose.yml`, `apps/worker/src/main.ts`, le module du serveur WebSocket s'il est séparé, et leurs tests.

1. `docker-compose.yml` : Postgres et Redis n'écoutent que sur `127.0.0.1` (préfixe `127.0.0.1:` devant chaque port publié). Les numéros de port ne changent pas.
2. Serveur WebSocket du worker : écoute sur `127.0.0.1` seulement. Une connexion dont l'`Origin` est présent et différent de `http://127.0.0.1:<port de la console>` ou `http://localhost:<port de la console>` est refusée. Le port vient de la configuration existante ; les tests Playwright utilisent un autre port que 4780, ils doivent continuer de passer.
3. Vérifier que rien d'autre ne dépend d'une écoute sur toutes les interfaces (`gate.yml`, `pnpm bookforge up`, `doctor`). Le dire dans la PR.

Tests : origine étrangère refusée, origine de la console acceptée, adresse d'écoute vérifiée.
