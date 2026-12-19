# Corrections après relecture, par PR

Cadre : corriger sur la **même branche**, test rouge avant le code, aucun test affaibli, aucun appel payant, aucun secret. Refusionner d'abord `origin/lot-1-clarte` dans la branche (pas de `--force`). Contrôle léger vert, puis contrôle complet lancé à la main. La PR reste en brouillon, rien n'est fusionné par la routine. Un point jugé faux après lecture du code : ne pas le coder, l'expliquer dans la description de la PR.

## PR 20 · 3.2-a sauvegarde (`claude/tache-3-2-etat-livre`)

1. Recherche de secrets : des octets d'image peuvent ressembler à `ghp_` et bloquer une sauvegarde saine. Exiger un motif long (`gh[pousr]_[A-Za-z0-9]{20,}`, `sk-ant-[A-Za-z0-9_-]{20,}`). Tester un binaire contenant `ghp_` seul (accepté) et une vraie forme de jeton factice (refusée).
2. `supprimer` refuse elle-même toute archive `finale-*`, en mémoire comme sur GitHub.

## PR 22 · 3.5-a remarques (`claude/tache-3-5-remarques`)

1. **Important.** `refuserCheckpoint` (`commands.ts`, vers 1265-1277) : contrôler la longueur de la note et calculer les remarques AVANT d'annuler le run actif. Test : note de 6 000 caractères, le run reste actif et rien n'est écrit.
2. Refus visant plus de 50 chapitres : une remarque ne doit jamais être perdue en silence. Stocker une seule remarque avec la liste de ses chapitres si le schéma le permet, sinon refuser avant toute écriture avec une phrase claire.
3. `collecterRemarques` : un périmètre illisible laisse un avertissement, jamais un silence.
4. Commande rejouée après un arrêt brutal : vérifier si c'est possible. Si oui, identifiant de remarque stable tiré de la commande.
5. Le test « change le titre » doit prouver quelque chose ou être renommé selon ce qu'il vérifie.

## PR 23 · 2.4-a garde de dépense (`claude/tache-2-4-garde-depense`)

1. `prisma.$transaction` de la réserve : `timeout` et `maxWait` explicites, pour qu'une attente de verrou ne mette pas un livre en pause à tort.
2. Montant `null` (non mesuré, commit `2d5a6ed` de 2.1) : la réserve compte, jamais zéro. Un test le prouve.

## PR 24 · 3.8b lien avec GitHub (`claude/tache-3-8b-source-github`)

1. **Important.** Liste des livres : ne jamais supposer qu'une seule page a tout rendu. Suivre `Link rel="next"` s'il existe, avec une borne, et échouer clairement si la borne est atteinte. La garde « ce livre existe déjà » interroge en plus la branche exacte du livre. Test avec plus de 30 livres sur deux pages.
2. **Important.** Doublon de contenu : `arreter`, puis `reprendre`, puis `arreter` doit envoyer trois fois. Ne refuser que si la DERNIÈRE commande envoyée pour ce livre est identique.
3. **Important.** Commande « incertaine » : chemin explicite « renvoyer », avec le même identifiant, permis seulement après une vérification fraîche qui ne trouve aucun passage. Pour `lancer`, une trace incertaine sans passage ni branche ne bloque pas le livre à vie. Jamais de renvoi automatique.
4. Trace « en_cours » relue après un arrêt brutal : « incertaine », jamais « déjà envoyée ».
5. Deux clics simultanés avec le même identifiant : le second reçoit le résultat du premier. Resserrer le test du double clic.
6. Livre dont l'état est invalide, trop gros ou d'une version inconnue : signalé dans la liste avec sa raison, jamais retiré en silence.
7. Source unique pour tout le processus (`globalThis`), pour que le budget d'appels et l'arrêt après un 401 soient partagés.
8. Cache `refs.json` : forme validée à la lecture ; invalide = ignoré.
9. `testerConnexion` : au plus un appel par 10 secondes.
10. Identifiant de commande : forme `cmd-<uuid>` exigée, comparaison exacte avec le titre du passage (jamais `includes` sur un fragment).
11. Messages : dire « limite atteinte » quand c'est la limite, pas « injoignable » ; dire qu'il manque l'empreinte d'une pièce quand c'est le cas.

Suite PR 24, après l'audit de sécurité :

12. **Important.** Tant qu'une commande identique est « incertaine », refuser tout NOUVEL identifiant pour elle, sans limite de 10 minutes : seule la voie « renvoyer » du point 3 est ouverte. Tester aussi plafond 20, puis 50, puis 20 : trois envois.
13. `jeton.ts` : ne jamais faire porter la clé en clair par une promesse (en mode `dev`, React peut l'envoyer au navigateur). Construire le `Jeton` dans le rappel d'`execFile` et ne résoudre qu'avec `Jeton | null`.
14. `testerConnexion` oublie d'abord la clé gardée en mémoire, pour tester vraiment la nouvelle.
15. `arreter` garde une marge réservée, hors plafond de commandes et budget de lecture. S'il ne peut vraiment pas partir, la phrase dit d'arrêter le passage depuis GitHub.
16. Gros fichiers : 15 secondes pour les en-têtes, puis un délai d'inactivité pour le corps. Un seul téléchargement de pièce à la fois.
17. Réponses mal formées (`null`, `retry-after` énorme) : code d'erreur fermé, jamais une exception.
18. Débit de commandes compté sur les traces du disque, pour survivre à un redémarrage.
19. `connexion-github.ps1` : contrôler le résultat d'`icacls` ; en échec, supprimer le fichier chiffré et sortir en erreur.
20. `estDansDepot` : comparer les chemins réels (`realpath`).
21. Description de la PR : après la fusion, recompiler la console sur le PC, puis vérifier qu'un en-tête `Host` étranger reçoit 421.

## PR 19 · 3.8m auteurs (`claude/tache-3-8m-auteurs`)

1. Fiche abîmée : rester signalée à chaque chargement, pas une seule fois, et garder un message clair sur sa page. Test : deux listages de suite.
2. Photo JPEG : s'arrêter à la fin de la première image, en tenant compte de `FF00` et des marqueurs de reprise ; rien de ce qui suit n'est gardé. Test avec des données après la fin.
3. Biographie reprise d'un ancien livre : marquée « à relire », et jamais utilisée dans un texte imprimé ni dans l'aperçu avant validation par l'auteur.
4. Enregistrement automatique : une frappe faite pendant un envoi est enregistrée ensuite ; prévenir avant de quitter la page s'il reste de la saisie non enregistrée.
5. Photo limitée à 40 millions de pixels.
6. Deux anciens auteurs de même nom : une seule fiche. Valeur écartée à la reprise (adresse invalide, plus de 10 profils) : le dire.
7. Photo et fiche modifiées sous le même verrou. Une erreur de lecture passagère ne vaut pas « fiche abîmée ».
8. Aperçu : ne pas couper après « M. » ou « Dr. ».

## PR 21 · 3.3-a conversions (`claude/tache-3-3-conversions`)

1. `refaire_chapitre` : refuser un livre ancien, en brouillon ou en cours d'écriture ; accepter un livre terminé ou en pause. Un test par état.
2. Répartition de la dépense : refuser dès que la somme dépasse le total, avec le bon message ; test à la limite.
3. Refus nommés pour l'auteur, le style et la biographie trop longs, au lieu du message générique.
4. Titre et sous-titre : refuser le caractère NUL ; type de livre et format contrôlés contre leur liste.
5. Texte normalisé une seule fois : l'empreinte et le contenu enregistré partent du même texte.
6. Phrase de panne : un nombre 429 isolé dans un texte ne suffit pas à dire « saturé ».

Suite PR 20, après l'audit des données (remplace le motif court du point 1 par `gh[pousr]_[A-Za-z0-9]{36,}`, ajoute `github_pat_`, et un chevauchement de lecture au moins aussi long que le motif) :

3. **Important.** Panne réseau pendant le téléchargement d'une sauvegarde : réessayer, puis ARRÊTER. Ne reculer sur la précédente que si l'archive téléchargée est réellement invalide.
4. **Important.** Restauration quand le code a une migration de plus : partir d'un schéma vide dans la même transaction, ou exiger une base vierge. Test sur un vrai PostgreSQL (contrôle complet), avec une migration factice qui crée une table liée à une ancienne.
5. La base ne doit contenir que le livre annoncé : contrôle avant la sauvegarde et après la restauration.
6. Réponse 404 : vérifier d'abord que le dépôt est lisible ; sinon refuser, jamais « aucune sauvegarde ».
7. Marque d'ouverture rejouable : « déjà présente » vaut succès après relecture. `DepotMemoire` refuse les doublons, comme GitHub.
8. Pièce d'empreinte fausse supprimée, pièce non `uploaded` ignorée ; fin du dump contrôlée dès la sauvegarde ; erreur de `stdin` écoutée ; `tar` avec un nom relatif ; migrations lues dans la base.

Suite PR 22, après l'audit des données :

6. Le contrôle de langue porte sur la demande SANS le bloc de remarques : une remarque avec un mot anglais ne doit jamais bloquer un chapitre. La longueur totale est contrôlée dès la commande, avant toute dépense.
7. `collecterRemarques` se limite aux runs `update-chapter` et aux refus de point de contrôle.
8. Corriger le message de `start-run` qui dit encore que la consigne ne dirige pas la réécriture.
9. Neutralisation des accolades répétée jusqu'à stabilité.
10. Retrait d'une remarque : noter dans DECISIONS ce qu'il faudra, à faire en 3.5-b.

Suite PR 23, après l'audit d'argent. **Deux règles tranchées par le pilote** :

3. **Plafond par langue.** La garde compare le plafond du run à la dépense de SA langue, pas à celle de tout le livre. Français = tout ce qui n'appartient pas à une autre langue (60 $ par défaut), chaque autre langue a son propre plafond (20 $ par défaut). Les juges et les étapes d'une langue sont bien rangés dans cette langue. Tests : français à 55 $ et langue neuve = 20 $ disponibles ; langue à 19,90 $ = refus.
4. **Important. Recherche web.** `max_uses` passe de 10 à 5. Réserve d'entrée = (recherches + 1) × demande + cumul des résultats à chaque passage, avec 15 000 jetons par résultat. Constantes nommées, notées « à mesurer au premier essai réel ». Test du pire cas.
5. Arrêt pour `plafond`, `plafond_absent`, `modele_sans_prix` ou `echeance` : motif enregistré, et jamais de remise en route automatique. Test : le run reste arrêté, aucun appel repayé.
6. Rien n'a pu partir (adresse introuvable, connexion refusée, annulation avant envoi) : réserve soldée à 0. Les autres pannes gardent la réserve.
7. Réponse reçue sans `usage` complet : la réserve est gardée, jamais 0.
8. Montant illisible dans le relevé : erreur claire, jamais ignoré.
9. Un livre créé à partir de maintenant part sur les nouveaux modèles, un livre déjà commencé garde les siens. Si c'est impossible sans toucher un fichier d'une autre tâche, l'écrire dans DECISIONS pour 2.4-b.
10. Conflit attendu avec 2.1 dans `main.ts` : garder l'avertissement du journal ET la garde.

## PR 17 · 6.2a modèles de schémas (`claude/tache-6-2a-modeles-schemas`)

1. **Important.** « € », « − », « ≤ », « ≥ », « ≈ », « × » : mesurés si la police les contient. Sinon, erreur qui nomme le texte et le caractère. « € » doit absolument passer (repli de police mesuré s'il le faut).
2. Accents décomposés : normalisation NFC à l'entrée.
3. Version liseuse : corps de 10,5 pt au moins.
4. Hauteur maximale : moitié de la ZONE DE TEXTE du format, pas de la page. Largeur de test du 5×8 = colonne réelle.
5. Message en une phrase : accepter « M. » et « Dr. ».
6. Test du mot trop long avec une vraie assertion ; identifiants générés inclus dans le contrôle des doublons.

## PR 18 · 6.3 dimensions (`claude/tache-6-3-formats`)

1. **Important.** Brancher la couverture sur le format : `context.ts:1414` et `visuals.ts:1003` appellent `expectedCoverGeometryForFormat` (autorisation donnée pour ces deux lignes). Test : livre 5×8 = couverture et dos 5×8 ; ancien livre inchangé.
2. Début allégé : le message aux lecteurs et le code « page 5 » restent au début, ou le code disparaît. Les QR codes ont été retirés par décision de l'auteur : ne pas en remettre.
3. Préface longue : elle passe en fin de livre au lieu de bloquer la fabrication. Test avec trois pages de préface.
4. En-tête courant : garde d'au moins 1,5 mm au-dessus du minimum pour les trois formats, mesurée par un test.
5. `Object.hasOwn` pour lire la table des formats.
6. Un test de rendu réel avec une gouttière de plus de 150 pages.

## PR 26
Branche : claude/tache-4a-4a-fiche (tâche 4a.4-A) ; base lot-1-clarte.
Verdict : BON (2 points mineurs, non bloquants)

Vérifié : les 6 fichiers touchés sont tous dans la liste autorisée ; les étapes 1 à 4 de la consigne sont faites ; aucun nom d'auteur ou de livre ; aucun conflit avec la PR 27 ni la PR 34 (aucun fichier commun) ; `ficheClarteSchema` est bien exporté (book.ts via `export *`), `ChapterBriefsPlan` aussi.

1. apps/worker/src/clarte/fiche.ts:44 (et fiche.test.ts) : la consigne demande « la fixture A4 actuelle passe toujours sans `clarte` ». Aucun test ne prend la vraie fixture A4 de `packages/llm/fixtures` ; les tests n'utilisent que des plans fabriqués. Scénario : un champ devenu obligatoire par erreur ne serait vu que par les autres tests de la fixture, pas par celui qui porte la garantie. Correction : dans architecture.test.ts, charger la fixture A4 existante (sans la modifier) et vérifier `chapterBriefsSchema.safeParse(...).success === true` et `controlerFiches` ne signale que « fiche absente » si on l'appelle.
2. apps/worker/src/clarte/fiche.ts:41 : le message dit « prépare » (avec accent) alors que la clé JSON que A4 doit corriger s'appelle `prepare`, et « reprend » est entre guillemets. Ce texte sera réinjecté comme rappel d'échec : le modèle peut ne pas relier « prépare » à la clé `prepare`. Correction : écrire « `prepare` » et « `reprend` » dans les deux messages ; ajuster le test qui accepte déjà `prepare|prépare`.

## PR 27
Branche : claude/tache-4a-3a-recettes (tâche 4a.3-A) ; base lot-1-clarte.
Verdict : À CORRIGER (une étape non faite, un test qui ne prouve rien)

Vérifié : fichiers touchés tous autorisés (persona.ts, narration.ts, seed.test.ts profils seulement, persona.test.ts) ; recette des 4 profils présente et sans nom d'auteur ; `narrationPourPrompt` (liste blanche de `CHAMPS_DE_NARRATION`) ne laisse pas passer `recette`, donc l'objet rendu reste identique ; l'upsert du seed met à jour `mechanics` sans casser les livres en cours ; pas de conflit de texte avec la PR 34 (ses changements dans seed.test.ts sont lignes ~304-350, la PR 27 ajoute à partir de ~351 ; seul le compte « 4 profils » de la ligne 296 n'est touché par aucune des deux).

1. packages/db/src/seed/narration.ts (fin de NARRATION_SEEDS) : étape 3 de la consigne non faite, pas de profil neutre pour « L'autoroute du millionnaire ». La PR le déclare honnêtement : `packages/db/src/seed.ts:288` exige exactement 4 profils, `seed.integration.test.ts` l.187, 242 et 8 (commentaire) attendent 4, et `seed.test.ts:296` attend `toHaveLength(4)` ; seed.ts et seed.integration.test.ts ne sont pas autorisés. Scénario : le style « Franc, qui bouscule » de la maquette n'a aucun profil, donc aucune recette en 4a.3-B. Correction demandée : décision de l'orchestrateur, soit autoriser seed.ts (garde l.288 passée à 5) et seed.integration.test.ts pour cette PR, soit rattacher explicitement à une autre tâche. Dans les deux cas, changer `toHaveLength(4)` en 5 dans seed.test.ts:296 (avec le nom neutre dans `arrayContaining`) dans cette PR ou celle qui ajoute le profil ; les nouveaux tests de recette bouclent déjà sur tous les profils. Nom neutre à proposer : « Voix frontale qui démonte les idées reçues » (sans « autoroute », « millionnaire », ni routes).
2. packages/db/src/seed.test.ts:379-385 (test « aucun nom d'inspiration dans une recette ») : ne prouve rien. `analysisSources` contient des phrases génériques (« Analyses publiques du dialogue socratique en vulgarisation ») et jamais un nom de livre ou d'auteur ; chercher cette phrase entière dans la recette ne peut pas échouer. Scénario qui passe à tort : une recette écrivant « comme Père riche, père pauvre » ou « dans l'esprit d'Alex Hormozi » reste verte. Correction demandée : tester une liste explicite de noms interdits (Hormozi, Kiyosaki, Carnegie, « Père riche », « Comment se faire des amis », « autoroute du millionnaire », DeMarco, plus `profil.inspiredBy` et `profil.name` s'ils existent), insensible à la casse et aux accents. Test à ajouter : une recette factice contenant « Hormozi » doit faire échouer la fonction de contrôle (extraire le contrôle en petite fonction pour le prouver).
3. packages/db/src/seed.test.ts (nouveau test « chaque profil porte une recette valide ») : le contrôle `min >= 0` est déjà garanti par le schéma, et `longueur > 10` n'attrape rien de réel. Sans gravité ; un test utile serait d'ajouter que `histoiresParChapitre.max` reste raisonnable (par exemple <= 6) pour éviter une recette qui demande 50 histoires. Optionnel.
4. Manque de preuve de l'étape « Fin » : la consigne exige « `narrationPourPrompt()` rend le même objet qu'avant » ; la PR l'affirme mais n'a aucun test (context.casseur.test.ts n'est pas autorisé). Correction : soit autoriser ce test, soit le remettre à 4a.3-B (qui touche consignes.ts) et le noter dans la fiche de la tâche.

**Arbitrage du pilote.** Le 5e profil se fait dans cette PR. Fichiers ajoutés à la liste autorisée : `packages/db/src/seed.ts` (garde du nombre de profils seulement, 4 → 5), `packages/db/src/seed.integration.test.ts` (comptes de profils), `docs/03` (nombre de profils) et `DECISIONS.md` (D-168, courte). Nom et textes neutres, jamais le titre ni l'auteur d'inspiration. Le point 2 est obligatoire. Le point 4 se prouve par un test du même objet avant/après, dans un nouveau fichier de test du worker. Le point 3 est facultatif. `seed.test.ts` : ne toucher qu'aux profils, la PR 34 touche aux juges.

## PR 30
Branche : claude/tache-4a-1a-questionnaire (tâche 4a.1 partie A), base voulue lot-1-clarte.
Verdict : À CORRIGER (rebase obligatoire ; logique des règles correcte pour l'essentiel ; 1 défaut de saisie et 1 de nombreAnnonce à traiter).

Fichiers propres à la PR (commits 3c25b0c et 179ef45, 10 fichiers) : tous dans la liste « Autorisés » (launch-brief, launch, questionnaire/*, index.ts, tests). Aucun fichier interdit touché par ces deux commits.

1. Branche périmée (divergence avec lot-1-clarte). `git diff origin/lot-1-clarte...origin/claude/tache-4a-1a-questionnaire` montre 26 fichiers, dont schema.prisma, migration reglages_du_livre, journal.ts (+114), gate.yml, config.ts, plan*.test.ts, e2e : ce sont les commits de l'ancienne tâche 2.1 (029d38f, 85f738a, 000432d), fusionnée depuis en squash (#12, ac5866f). En deux points, la branche diffère encore de lot-1-clarte : packages/llm/src/journal.ts (l.106-123 : la branche écrit un montant invalide à "0", lot-1-clarte l'écrit à null "jamais 0") et journal.test.ts l.84-87 (test inversé), plus les docs/CLI essai/console absents de la branche.
   Scénario : fusion telle quelle = conflits sur journal.ts/test, et risque de ressusciter le « 0 » (une dépense invalide passe pour un appel gratuit), ou de refaire la migration 20261219220000.
   Correction : `git rebase --onto origin/lot-1-clarte 029d38f claude/tache-4a-1a-questionnaire`, puis vérifier que `git diff origin/lot-1-clarte...` ne montre plus que les 10 fichiers ci-dessus. Test : aucun nouveau ; le journal.test.ts de lot-1-clarte doit rester inchangé.

2. packages/shared/src/questionnaire/conversion.ts:45 (et 46) : `titre: z.string().min(1)` accepte « \u0020\u0020\u0020 » (espaces seuls) et un caractère NUL ; sousTitre idem. Le bref durci (launch-brief.ts l.30-35) refuse NUL et vide après rognage, mais le titre, qui part en base, n'a pas ce garde.
   Scénario : `questionnaireVersLivre({...saisie, titre: "   "})` rend un livre au titre blanc ; titre "A\u0000B" échoue plus tard à l'écriture PostgreSQL. 
   Correction : refuser un titre vide après trim et tout NUL (sans rogner le titre rendu : on garde le texte exact, on refuse seulement), même garde pour sousTitre.
   Test : titre "   " et "A\u0000B" lèvent ; titre "  Sept…  " reste rendu au caractère près (test existant).

3. conversion.ts:35-40 et 98-103 : `style.livreModele` est accepté et recopié dans le bref pour N'IMPORTE quel style, pas seulement « d'après un livre ». Titre et auteur d'un livre d'inspiration sont donc stockés dans le bref d'un livre « Ma propre voix » ou « Fable… », alors que la consigne les réserve au choix « d'après un livre » et à l'écran.
   Scénario : saisie {cle:"voix-de-l-auteur", livreModele:{titre:"X",auteur:"Y"}} -> brief.style.livreModele rempli ; tout code de 4a.1-B qui lit le brief sans tester la clé peut le laisser entrer dans une consigne.
   Correction : refuser (superRefine) ou retirer livreModele quand cle != STYLE_D_APRES_UN_LIVRE.
   Test : saisie voix-de-l-auteur + livreModele -> refusée (ou brief.style sans livreModele).

4. conversion.ts:156-160 : liste NON_COMPTABLES incomplète. `nombreAnnonce("3 millions de lecteurs")` rend 3, `nombreAnnonce("13 mètres de haut")` rend 13, « 5 kilos », « 20 pour cent » (ok), « 40 degrés »… Un nombre annoncé fausse ensuite le sommaire (la valeur sert à forcer le nombre de chapitres).
   Correction : ajouter millions/million/milliards/milliard/mètres/mètre/kilos/kilo/litres/degrés/pourcent/pays? (au minimum quantités et mesures usuelles) ; ne pas élargir plus.
   Test : « 3 millions de lecteurs », « 5 kilos en 30 jours » -> null.

5. questionnaire.test.ts : tests qui prouvent peu.
   - l.80-86 « garde le premier nombre annoncé quand une année suit » et l.172-178 : corrects mais ne couvrent pas « 12 ans » placé AVANT un nombre annoncé réel (« Dès 12 ans : 7 habitudes » doit rendre 7).
   - Aucun test de saisie : sousTitre, targetWords hors bornes, histoires > 30, style avec livreModele sur style non « d'après un livre », titre blanc, NUL. 
   - « refuse une saisie invalide » (l.147-150) ne vérifie que `toThrow()` sans message.
   Test à ajouter : les cas des points 2, 3, 4 plus « Dès 12 ans : 7 habitudes » = 7.

6. Hors périmètre de code mais à noter : le cadre commun demande une décision dans DECISIONS.md (D-160 dernier vu) alors que DECISIONS.md n'est pas dans « Autorisés » ; la PR n'en ajoute pas. À faire au moment de la fusion, en le disant.

Vérifié sans défaut : six types et moules corrects (2 guide, 4 essai, pas de fiction) ; marque aucune/fin(brandMentions 0)/livre conforme ; chaine "clarte-1" sans défaut dans options et bref ; ancien bref valide (test l.107-115 de launch-brief.test.ts) ; version: 1 gardée ; accordPublication/nomsChanges refusés sur un fait (.strict) ; « Williams Jullin » dans STYLES.profil est le nom d'un profil seedé (seed/narration.ts), pas imprimé ; aucun nom d'auteur ou de livre d'inspiration dans le code ni les fixtures (« T »/« A » seulement) ; nombres en lettres 3 à 100 vérifiés à la main (21, 71, 77, 80-99) ; pas de collision d'export dans shared.

**Arbitrage du pilote.** Point 1 : déjà fait par le pilote (fusion de `lot-1-clarte`, sans `--force`) ; commence par `git pull`. Point 3 : `livreModele` n'est gardé que pour le style « d'après un livre ». Point 4 : liste complétée (millions, milliers, lecteurs, mètres, euros…), et en cas de doute rendre `null`, jamais un nombre faux. Point 6 : `DECISIONS.md` autorisé, une décision courte D-169.

## PR 37
Branche : claude/tache-4a-2a-faits (tâche 4a.2 partie A), base lot-1-clarte.
Verdict : À CORRIGER (module propre et dans le périmètre ; 1 point de la consigne non fait, 1 risque de signature, 1 incohérence R3).

Fichiers : 4 (apps/worker/src/clarte/{faits,histoires}.ts et leurs tests), tous autorisés. Aucun nom d'auteur ni de livre. Pas de fait inventé.

1. histoires.ts:71-83 : consigne 5 « sinon, garde-la avec réserve » non faite. Une histoire dont le lien avec un fait est incertain (aucun id commun, aucune source commune avec un fait réfuté) sort avec la consigne « sans rien inventer » et AUCUNE réserve ; la réserve n'existe que pour un fait en `precaution` lié par id (l.74). Pire : une histoire liée à un fait ABSENT de R3 (non recoupé, donc réserve côté faits.ts:57) est gardée sans réserve.
   Scénario : R2 a f1 (source autre.test/x), R3 dit refute pour f1, R4 a h1 (source exemple.test/h1) sans factIds -> h1 gardée, texte de consigne identique à une histoire sûre. Test histoires.test.ts:78-85 s'intitule « gardée avec réserve » mais n'asserte que `toHaveLength(1)` : il ne prouve pas la réserve.
   Correction : définir ce qu'est un lien « incertain » (ex. faits R3 refutés existent et l'histoire n'a ni factIds ni source reconnue ; ou factIds contenant un id absent de R3) et ajouter la réserve ; au minimum, renommer le test si la décision est « pas de réserve » et la noter à Will.
   Test : asserter `consigne` contenant « Réserve » dans ce cas ; id lié absent de R3 -> réserve.

2. histoires.ts:49-56 : la signature diffère de la consigne `histoiresDuLivre(r4, recitsAuteur)` : le 3e paramètre `faits` est facultatif avec défaut `{}`. Un appelant de 4a.2-B qui l'oublie obtient SANS erreur aucune exclusion de fait réfuté (histoire fondée sur du faux transmise comme sourcée).
   Correction : rendre `faits` obligatoire (le type accepte déjà null/undefined). Test : le test d'appel sans 3e argument (aucun aujourd'hui) disparaît ; ajouter un test de type ou d'appel avec { r2: null, r3: null }.

3. faits.ts:39-40 vs histoires.ts:58-61 : incohérence si R3 contient deux verdicts pour le même factId (le schéma R3 n'impose pas l'unicité, seul R2 le fait). faits.ts garde le DERNIER verdict (Map.set écrase) : refute puis confirme -> fait gardé. histoires.ts traite le fait comme réfuté dès qu'un verdict refute existe (filter sur tous). Le fait reste donc dans la liste des faits sûrs alors que les histoires qui s'y appuient sont écartées, ou l'inverse selon l'ordre.
   Correction : choisir la règle la plus prudente (un seul refute suffit à écarter) dans faits.ts aussi. Test : R3 [refute f1, confirme f1] -> f1 dans ecartes et absent de faits.

4. histoires.ts:34-36 normaliser : minuscule sur tout le chemin d'URL (les chemins sont sensibles à la casse), et « http » vs « https » ou « www. » ne s'apparient pas. Effet : soit fausse égalité (rare), soit réfutation manquée pour une même page écrite différemment, donc histoire fondée sur un fait réfuté gardée. 
   Correction : ignorer schéma et « www. », garder la casse du chemin. Test : http://exemple.test/a et https://www.exemple.test/a/ = même source.

5. histoires.test.ts:35-39 : `expect(consigne).not.toMatch(/change les noms/i)` ne prouve rien (le texte réel ne contient jamais cette phrase) ; faits.test.ts:17-22 « couvre chaque statut » ne vérifie que `faits+ecartes == 1`, pas le traitement propre à chaque statut (déjà couvert plus bas, donc redondant). 
   Correction : asserter que la consigne avec accord contient « vrais noms sont permis » et que celle sans accord ne le contient pas ; Test à ajouter : accordPublication true + nomsChanges true -> « noms sont changés » (existe), accordPublication false -> noms changés (manque).

6. Non couvert : récit d'auteur au texte vide ou blanc (id auteur-N attribué, texte vide transmis au rédacteur) ; R2 sans facts mais R3 refute (cas id seul, ok dans le code, non testé directement avec r2 null : testé l.69-76, ok).
   Correction : ignorer les récits blancs en gardant la numérotation stable (auteur-N d'après la position d'origine), avec test.

Vérifié sans défaut : refute exclu, precaution -> réserve avec note, absent de R3 -> réserve, R3 nul -> tout gardé avec réserve ; récits de l'auteur hors trueStorySchema, ids stables auteur-1/2 ; racontée : « n'ajoute rien », noms changés par défaut, vrais noms seulement avec accord et sans nomsChanges ; inventée toujours annoncée ; entrées non modifiées ; types structurels sans dépendance à 4a.1-A ; module pur.

**Arbitrage du pilote.** Point 2 : paramètre obligatoire. Point 3 : une seule règle partagée par les deux modules, le verdict le plus sévère l'emporte. Décision courte D-170 dans `DECISIONS.md`.
