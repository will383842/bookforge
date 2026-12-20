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


## PR 28
Branche : claude/tache-6-2b1-module (tâche 6.2 partie B1, HEAD 1f923b1). Relecture en lecture seule, rien exécuté.
Verdict : À CORRIGER (aucun point critique ; 3 points moyens, 3 mineurs).

Fichiers propres à B1 : apps/worker/src/clarte/schemas.ts, retrait-schema.ts et leurs tests, tous autorisés. Le reste du diff vient de 6.2A. Pas de bleu, pas de nom d'inspiration, seed.test.ts non touché (pas de conflit avec la PR 27).

1. schemas.ts (consigneDuSchema / schemaVisuelSchema) : la consigne dit « refuse si le schéma n'aide pas », mais le schéma de sortie {figKey, schema} strict ne permet aucun refus. Scénario : le modèle juge qu'un schéma n'aide pas, il n'a aucune sortie valide, donc il invente un schéma ou la sortie est invalide. Correction : ajouter une variante de sortie (par exemple {figKey, refus: string}) acceptée par le schéma Zod. Test à ajouter : une sortie de refus est acceptée, une sortie ni schéma ni refus est rejetée (le test actuel ne vérifie que la présence du mot « refuse »).
2. schemas.ts (contexteDuJugeSchema, fonction resume) : tous les textes du modèle sont aplatis en lignes « - texte ». Les rôles (titre, message, altText, légende), la colonne des cellules d'une comparaison, l'ordre des étapes et la structure de l'arbre sont perdus. Scénario : le juge ne peut pas vérifier le « message unique » ni qu'une cellule correspond à sa colonne. Correction : étiqueter chaque texte par son rôle et sa position. Test : le résumé d'une comparaison contient les colonnes, celui d'étapes garde l'ordre.
3. retrait-schema.ts (recoller) : le texte est normalisé (espaces de fin de ligne, \n{3,}, \n de tête) même quand rien n'est retiré (balise absente et pas de renvoi). Scénario : un chapitre sans changement voulu change d'octets, donc d'empreinte ; en B2 la règle « passage identique = aucun appel » et la ChapterVersion en pâtissent. Correction : renvoyer le texte tel quel si ni balise ni renvoi n'est retiré. Test : texte avec espaces de fin de ligne et balise absente ressort identique.
4. retrait-schema.ts (LIGNE_LEGENDE) : la légende n'est retirée que si elle est collée sous une balise seule sur sa ligne, au format « Figure N — ». Balise en milieu de ligne ou ligne vide intercalée : légende orpheline. Les gabarits E0/E3 n'imprimant pas de légende dans le texte (elle vient d'asset.caption), le format supposé n'est pas confirmé. Risque inverse : une vraie ligne « Figure 3 : ... » juste sous la balise est supprimée. La phrase de renvoi est retirée par sous-chaîne, première occurrence, ce qui peut couper un mot ou toucher une occurrence éloignée de la balise. Correction : ancrer sur des limites de phrase et restreindre à la proximité de la balise. Tests : balise en milieu de ligne, ligne vide intercalée, renvoi contenu dans un mot plus long.
5. schemas.test.ts : le test « est déterministe et ne cite aucun nom d'inspiration » ne vérifie que le déterminisme ; « donne les limites » ne cherche que les sous-chaînes « 70 » et « 160 ». Correction : tester la liste de noms interdits, et les limites avec leur contexte.
6. Base périmée : B1 embarque 6.2A à 141b895 ; la PR 17 est passée à fa8d60a (NFC à l'entrée, abréviations « M. » et « Dr. », identifiantsGeneres comptés dans les doublons). Rebaser B1 sur la PR 17 après sa fusion (git rebase --onto). La consigne du modèle ne dit pas que les identifiants générés (num-<id>, <libelleOui.id>-<i>) partagent l'espace des identifiants : une collision donne un refus « invalide ». Ajouter une phrase à la consigne.


**Arbitrage du pilote.** Tous les points sont à faire. Point 1 : sortie `{figKey, refus}` avec une raison courte. Point 3 : rien à retirer = texte rendu octet pour octet. Point 4 : en cas de doute sur la légende ou le renvoi, ne rien retirer et le signaler dans le résultat. Point 6 : la PR 17 n'est pas encore fusionnée ; fusionner dès maintenant `origin/claude/tache-6-2a-modeles-schemas` dans la branche, le pilote refera la base après la fusion de la 17.


## PR 34
Branche : claude/tache-5-2a-juges (tâche 5.2 partie A, HEAD 85aa640 ; base : claude/tache-1-5-outil-essai = PR 11). Relecture en lecture seule, rien exécuté.
Verdict : À CORRIGER (1 point bloquant sûr, 1 grave, 4 moyens, 2 mineurs).

1. BLOQUANT. packages/db/src/seed.ts:282 : checkSeedInvariants exige encore JUDGE_SEEDS.length === 46 (message « 46 définitions... »). Le seed en compte maintenant 56. Scénario : checkSeedInvariants() renvoie un problème ; seed-cli.ts l'appelle avant runSeeds donc le seed s'arrête, et le test seed.test.ts:107 (`expect(checkSeedInvariants()).toEqual([])`) échoue. Le seed.ts n'est pas dans le diff de la PR. Correction : 56 (28 clés × 2 langues) et le message ; ne pas compter de façon figée sans les cinq juges de clarté. Test : celui de la ligne 107 le couvre déjà, il faut le garder vert.
2. GRAVE. packages/cli/src/lib/plafond.ts (coutEnvoiPireCas) : le pire cas d'un appel additionne 6 envois × [16k + 128k de sortie] × 6 continuations pause_turn, soit environ 118 $ par appel en Sonnet et environ 590 $ en Opus (ordre de grandeur, dépend de la taille de request.compiled). Scénario : tout --plafond inférieur à ce montant refuse tous les appels ; l'aide du CLI et le test « plafond atteint » (plafond: 5, commentaire qui admet que 5 $ est sous le pire cas d'un appel) montrent que l'outil ne peut rien juger avec un plafond ordinaire. Correction : borner le pire cas d'un appel de juge par les jetons de sortie réellement demandés, ou changer exemple et message. Test : un plafond réaliste qui juge au moins un piège.
3. calibrate / pieges.ts, fixture piege-fautes-plantees : rattachée à L12-clarte, dont la grille (sujet nommé, mots expliqués, phrases comprises) ne couvre pas l'orthographe. Scénario : en réel le piège n'est jamais « trouvé » ; le test simulé passe quand même. Correction : rattacher à un juge qui couvre la langue (J9 seul) ou ajouter un critère ; test d'adéquation piège-grille.
4. judges.ts (X-exactitude) et fixtures anecdote-sans-origine, mythe-hemispheres : pas d'extraContext, donc ni faits ni statuts d'histoires, alors que la mission dit « d'après les faits et statuts fournis ». Scénario : le juge valide sans pouvoir détecter le défaut, ou rate le piège en réel. Correction : fournir faits et statuts dans les fixtures, et une consigne « sans faits fournis, ne pas noter ».
5. judges.ts (H-harmonie, X-exactitude, V-voix) : aucune règle d'abstention quand le contexte (bible, faits, recette) est vide ; un juge peut donner 9/10 sans avoir lu de quoi juger. Correction : règle explicite dans la grille ; test seed qui la vérifie.
6. pieges.ts, boucle des témoins : les juges texte seul (L12-clarte, L-lecteur) reçoivent readingContract et extraContext du témoin, contrairement aux pièges (« texte seul, jamais la fiche »). Sans effet aujourd'hui (témoins sans contexte), mais aucun test. Correction : appliquer la même coupure et la tester.
7. Mineur : piege-chiffre-schema.json dit encore « juge prévu en 5.4 » alors que la consigne dit 6.2-B2. JUGES_CLARTE_CLES est défini deux fois (packages/db/src/seed/judges.ts et packages/cli/src/lib/pieges.ts), risque de dérive : importer une seule source.
8. Information : essai.ts, essai.test.ts, plafond.ts sont hors liste autorisée mais justifiés par les deux réserves de la PR 11. minCharges 2 sur des juges bloquants force des reproches même sur un texte sain (convention existante).

Vérifié conforme : seuils 3/3 (fait-faux, contradiction) et 2/3 ailleurs ; classique sans les juges de clarté ; --real --pieges sans plafond refusé avant tout appel ; plafond atteint = non exécuté, code 1 ; voix-differente n'attend plus ; chiffre-schema reste en attente ; --plafond lu dans index.ts, NaN refusé par validerPlafond ; tribunal.ts charge les juges par clé (pas en bloc), donc les anciens livres ne reçoivent pas les cinq nouveaux ; pas de bleu ni de nom d'inspiration.
Conflit PR 27 : seed.test.ts, les deux PR modifient des blocs différents (juges contre recettes) ; fusion textuelle probable sans conflit, à confirmer au rebase.


**Arbitrage du pilote.** Point 1 : `packages/db/src/seed.ts` est autorisé, 46 devient 56, message compris ; ne toucher à AUCUNE autre ligne (la ligne des profils appartient à la PR 27). Point 2 : `pause_turn` n'existe qu'avec un outil serveur ; un juge n'en a aucun, donc aucune continuation dans son pire cas. Garder la relance à 128 000 dans le calcul tant que le transport peut la faire : le pire cas ne doit jamais être sous-estimé. Ne pas modifier `packages/llm`. L'exemple et l'aide donnent un plafond qui permet vraiment de juger, et le refus dit le minimum nécessaire. Tests : appel avec outil serveur = calcul actuel inchangé ; juge sans outil = sans continuation ; un plafond réaliste juge au moins un piège. Points 3 à 7 : à faire. Point 3 : rattacher à J9. Point 5 : contexte vide = « non jugé », jamais une note. Décision D-171.


## PR 31

Branche : `claude/tache-3-8i-depenses-reglages-styles`, commit relu `ed688c6`, comparée à `claude/tache-3-8c-coque-console`.
Relecture par lecture du code, aucun test lancé. Chemins relatifs à `apps/studio/src/` sauf mention contraire.

**Verdict : À CORRIGER** (13 points ; 1 à 5 bloquants).

1. **GRAVE. Total faux affiché comme complet.** `lib/source/source.ts:237`, `lib/depenses/livres.ts:29-37`, `app/depenses/page.tsx:29`.
   - Défaut : `listerLivres` ignore en silence un livre illisible, et la page appelle `calculerDepenses(c.livres, [])` avec une liste de manquants toujours vide. Le bandeau `total-incomplet` ne peut donc jamais s'afficher.
   - Scénario : deux livres, l'un à 40 $, l'autre (30 $) avec un `etat.json` cassé. L'écran dit « Total 40 $ ». Si tous sont illisibles : « Aucune dépense pour l'instant ». La consigne demande « livre illisible signalé comme manquant dans le total ».
   - Correction : `listerLivres` rend aussi la liste des livres non lus (fichier de la tâche 3.8b : à coordonner) ; la page la transmet à `calculerDepenses`.
   - Test : deux livres dont un au JSON cassé ; la page montre `total-incomplet` et « Total au moins ». Le test actuel ne vérifie que la fonction pure.

2. **Important. Plafond par langue absent.** `app/depenses/page.tsx:117-120` et `136-140`.
   - Défaut : « Par livre » montre un seul plafond, qui est la somme de toutes les langues dans l'exemple du contrat (`packages/shared/src/console/exemples/livres.ts:224` : 6000 + 6000). « Par langue » n'affiche aucun plafond, alors que `langues[].plafondCentimes` existe.
   - Scénario : anglais à 19,90 $ sur 20 $, livre à 60 $ sur 80 $. L'écran donne l'impression qu'il reste 20 $, alors que l'anglais est au bord de l'arrêt.
   - Correction : sous chaque livre, une ligne par langue « dépensé sur plafond ». Le contrat ne dit pas si `depense.plafondCentimes` est le total ou le français seul : le préciser dans `etat.ts:185` (question au pilote), puis en déduire le plafond du français.
   - Test : l'exemple « terminé » affiche « 15 $ sur 20 $ » pour l'anglais.

3. **Important. Conflit entre deux onglets : message faux et impasse.** `lib/reglages-console/reglages.ts:81-82`, `app/reglages/formulaire.tsx:17-32`.
   - Défaut : le message dit « Recharge la page ; ce que tu as saisi est gardé ». Les champs ont seulement un `defaultValue` : le rechargement efface la saisie. Sans rechargement, la version reste périmée et chaque essai échoue.
   - Correction : dire la vérité et proposer deux boutons, « Garder ma saisie » (reprend la version actuelle, au clic seulement) et « Voir l'autre version ».
   - Test : deux onglets, second enregistrement en conflit, saisie toujours présente puis enregistrée.

4. **Important. Console arrêtée : saisie perdue sans message.** `app/reglages/formulaire.tsx:28-32`.
   - Défaut : `await enregistrer(...)` sans `try/catch` dans la transition ; un rejet part vers la page d'erreur et le formulaire disparaît.
   - Correction : attraper l'échec, garder le formulaire, afficher « Pas enregistré. Ton texte est toujours là : réessaie. »
   - Test : couper la requête, cliquer sur Enregistrer, vérifier la valeur et le message.

5. **Important. Les tests navigateur de la PR ne tournent nulle part.** `tests/e2e-ui/depenses.spec.ts:8-10`, `tests/e2e-ui/reglages.spec.ts:7-9`.
   - Défaut : ils sont sautés si `BOOKFORGE_CONSOLE_SOURCE` ou `BOOKFORGE_CONSOLE_DIR` manquent, et aucune des deux n'est posée dans `.github`, `scripts` ou `playwright.config.ts`. Le contrôle vert actuel est le passage léger d'un brouillon : il ne lance ni Vitest ni Playwright.
   - Correction : démarrer un serveur dédié dans le test avec un dossier jetable, comme `nouveau-livre.spec.ts` (PR 36), puis faire passer le contrôle complet.
   - Test : le rapport de la CI ne compte aucun test sauté pour ces deux fichiers.

6. **« Actuellement 60 $ » reste affiché après un changement.** `app/reglages/formulaire.tsx:80`. Enregistrer 45,50 $ : l'écran dit « enregistré » et « Actuellement 60 $ ». Correction : afficher la valeur rendue par l'action, et `revalidatePath("/reglages")`. Test : le texte suit l'enregistrement.

7. **Collage coupé en silence.** `app/reglages/formulaire.tsx:59` et `:99` : `maxLength={200}`. Coller 250 caractères en garde 200 sans le dire. Correction : retirer `maxLength` et ajouter une phrase qui nomme le champ et le dépassement (aujourd'hui `reglages.ts` dirait seulement « Un des réglages n'est pas valide »). Test : collage de 250 caractères, message clair.

8. **Auteur archivé remplacé en silence.** `app/reglages/page.tsx:52`. L'auteur par défaut est archivé, la liste retombe sur « Je saisis un nom », et le prochain enregistrement d'un autre champ efface `auteurId`. Correction : garder l'option « Nom (archivé) » et prévenir. Test : auteur archivé, changement du plafond seul, `auteurId` inchangé.

9. **Réglages sans effet annoncés comme actifs.** `app/reglages/page.tsx:38` : « Ce qui sert de départ à chaque nouveau livre ». La PR 36 ne lit pas ces réglages, et ses clés de papier (`5x8`, `5.5x8.5`, `6x9`) diffèrent des libellés en cm d'ici. « E-mail d'alerte » (`formulaire.tsx:93-102`) n'est lu par aucun code. Correction : une seule liste de papiers, partagée ; brancher dans la PR 36 (point 10 de sa revue) ; en attendant, écrire « pas encore branché » ou masquer. Test : plafond réglé à 45 $, nouveau brouillon à 45 $.

10. **Deux listes de styles différentes.** `lib/reglages-console/styles.ts` : `offre-directe`, `parabole-argent`, `relations-humaines`, `methode-lente`. PR 36 : `direct-et-chiffre`, `dialogue-qui-enseigne`, `chaleureux`, `franc-qui-bouscule`. Seul `williams-jullin` est commun : Will voit sur « Styles » des styles qu'il ne peut pas choisir. Correction : un seul registre, lu par les deux écrans. Test : mêmes clés des deux côtés.

11. **« Pas d'internet » affiché à tort.** `lib/depenses/livres.ts:36`, `app/depenses/page.tsx:53` : `limite_atteinte` (limite de GitHub) est traité comme une coupure. Correction : message propre à ce cas. Test : alerte `limite_atteinte`.

12. **État d'attente manquant.** Aucun `loading.tsx` pour `/depenses`, `/reglages`, `/styles`. La lecture des livres passe par le réseau : l'écran reste figé. Correction : forme grise (CONSOLE.md). Test : source lente, forme visible.

13. **Mineurs.**
    - `lib/depenses/livres.ts:3` et `mode.ts` : source factice propre à l'écran, exemples importés par chemin relatif dans le code de production. Passer par `lib/source`.
    - `app/reglages/actions.ts:22` : `Number()` accepte « 1e3 » et « 0x10 » comme plafond. Reprendre la règle stricte de la PR 36 (`centimesDepuisTexte`).
    - `lib/reglages-console/connexion.ts:36-45` : peut dire « expire dans 0 jour ». Dire « expire aujourd'hui ».
    - `lib/depenses/livres.ts` n'a aucun test, alors qu'il compte dans le seuil de 87 % des branches.

Vérifié et correct : additions en centimes entiers ; mois « non mesuré » ; aucun champ de clé ni jeton affiché ou journalisé ; « Ajouter un livre modèle » masqué ; aucune couleur bleue relevée ; aucun seuil baissé.


**Arbitrage du pilote.**

- Point 1 : ajouter à `lib/source/source.ts` une fonction qui rend les livres ET les livres non lus, SANS changer la signature de `listerLivres` (la PR 24 corrige ce fichier en même temps). Ajout minimal.
- Point 2 : `depense.plafondCentimes` est le total de toutes les langues. Plafond du français = ce total moins la somme des `langues[].plafondCentimes`. L'écrire en commentaire dans `etat.ts`, sans changer le schéma. Si le résultat est négatif : « non mesuré », jamais un montant inventé.
- Points 9 et 10 : source unique des styles = `packages/shared/src/questionnaire/styles.ts` (PR 30, pas encore fusionnée) ; clés de papier = `5x8`, `5.5x8.5`, `6x9` (PR 18). Adopter les clés de papier maintenant. Le branchement des styles se fait après la fusion de la PR 30 : le dire dans la PR, ne pas recopier la liste. D'ici là, les réglages sans effet disent « pas encore branché ».
- Point 5 : serveur dédié dans le test, dossier jetable, source factice. Aucun test sauté.
- Autres points : à faire.


## PR 36

Branche : `claude/tache-3-8d-nouveau-livre`, commit relu `49b3aba`, comparée à `claude/tache-3-8c-coque-console`.
Relecture par lecture du code, aucun test lancé. « assistant » = `apps/studio/src/app/nouveau/[id]/assistant.tsx`. Autres chemins relatifs à `apps/studio/src/` sauf mention contraire.

**Verdict : À CORRIGER** (12 points ; 1 à 4 bloquants).

1. **GRAVE. Deux onglets : l'autre texte est écrasé sans accord, et le récapitulatif peut mentir.** assistant `:119-123`, `:132-139`, `:701-710`.
   - Défaut : en conflit, la page adopte tout de suite la version de l'autre onglet (`versionRef.current = r.versionActuelle`) et garde son lot. La frappe suivante, « Continuer », la fermeture ou le départ de la page renvoie ce lot, sans clic sur « Garder mon texte ». De plus, seul le champ en attente est envoyé : le reste de l'écran garde les anciennes valeurs.
   - Scénario : onglet A met le plafond à 20 $. Onglet B (ouvert avant, plafond 60 $) change le titre : conflit. Une lettre de plus, et le titre de A est écrasé. Le récapitulatif de B montre 60 $ alors que le disque contient 20 $ : le montant affiché n'est pas celui qui serait lancé.
   - Correction : en conflit, bloquer tout envoi (minuterie, `aller`, `pagehide`, démontage) et garder le message à l'écran. Deux boutons : « Garder mon texte » (adopte la version au clic, envoie TOUTES les réponses) et « Prendre l'autre version » (recharge depuis le disque).
   - Test navigateur : deux onglets ; frappe après conflit, le disque ne bouge pas ; puis chaque bouton, et récapitulatif identique au disque.

2. **Important. Des tests existants vont casser.** `tests/e2e-ui/exigences-ux.spec.ts:51, 82, 128` et `tests/e2e-ui/parcours.spec.ts:25`.
   - Défaut : ils cherchent `champ-titre`, `bouton-suivant` et `bouton-generer` sur `/nouveau`, alors que l'ancien formulaire est passé à `/nouveau/ancien`. Un brouillon de PR ne lance ni Vitest ni Playwright : la CI ne le montre pas encore.
   - Correction : pointer vers `/nouveau/ancien` sans retirer une seule assertion, puis contrôle complet vert avant fusion.

3. **Important. Dernière réponse perdue si la page est fermée vite.** assistant `:137-150`.
   - Défaut : attente de 600 ms, puis action serveur au `pagehide`, que le navigateur peut annuler. La consigne demande l'enregistrement à chaque réponse. Le test actuel attend « enregistré » avant de fermer.
   - Correction : envoi immédiat pour les choix et à la sortie d'un champ ; au départ, `fetch` avec `keepalive` (ou `sendBeacon`) et alerte `beforeunload` tant que quelque chose attend.
   - Test : choisir un type, fermer aussitôt, rouvrir : le choix est là.

4. **Important. Une valeur refusée bloque tout, sans dire pourquoi.** `lib/nouveau/depot.ts` (« Une réponse n'a pas le bon format. »), assistant `:119-123` et `:520`.
   - Défaut : longueur à -5 ou 99 999 999, ou texte de plus de 20 fois la limite : le lot entier est refusé, y compris les bonnes réponses. `r.erreur` n'est jamais affiché ; l'écran dit seulement de réessayer, ce qui échouera toujours.
   - Correction : afficher `r.erreur`, nommer le champ, enregistrer les autres réponses.
   - Test : longueur -5 puis titre changé ; le titre est enregistré, la longueur est signalée.

5. **Message de plafond faux.** `lib/nouveau/brouillon.ts:249` : au-dessus du maximum (1 000 000 $), l'écran dit « au moins 1 $ ». Correction : message propre au maximum. Test : 1 000 001 $.

6. **Fichiers hors liste.** `apps/studio/AGENTS.md` et `apps/studio/CLAUDE.md`, générés par `next dev`. À retirer de la PR.

7. **Accessibilité.** assistant `:377-403`, `:423-433`, `:512-540`, `:573-587` : les erreurs du livre modèle, des histoires, de la longueur, du papier et du plafond ne sont pas reliées au champ (`aria-describedby` absent). `:174-178` : après « Continuer » en erreur, le focus ne va pas au champ fautif. Test : focus sur le premier champ en erreur, description lue.

8. **Panne de disque annoncée comme un brouillon disparu.** `lib/nouveau/depot.ts:47-49`, `app/nouveau/[id]/page.tsx:21` : toute erreur de lecture devient « n'existe pas ou n'existe plus ». Will croit son texte perdu. Correction : distinguer « absent » de « illisible pour l'instant, réessaie ». Test : lecture qui échoue ; cette branche n'est pas couverte.

9. **Histoire supprimée sans retour possible.** assistant `:438` : un clic efface jusqu'à 5 000 caractères, et l'effacement est enregistré. Correction : `FenetreConfirmation` (déjà utilisée pour les brouillons) si l'histoire n'est pas vide, ou « Annuler ». Test : annulation, texte intact.

10. **Réglages et styles non partagés avec la PR 31.** `lib/nouveau/registres.ts:18-20, 85-131`, `lib/nouveau/brouillon.ts:94-118`. Auteur, paiement, plafond et papier par défaut ne viennent pas de la page Réglages ; les listes de styles et de papiers diffèrent de celles de la PR 31. Correction : un registre commun et des valeurs de départ lues dans les réglages, dans la deuxième PR fusionnée. Test : voir PR 31, points 9 et 10.

11. **« Ton livre est prêt » sans contrôle du contrat.** assistant `:636-657` : la phrase s'affiche si `ecranBloquant` est nul, mais `construireCommandeLancer` (donc `commandeSchema`) n'est appelé par aucun écran. Consigne 8 : commande validée. Correction : valider côté serveur à l'ouverture du récapitulatif et afficher la raison du refus. Test : réponse acceptée par l'écran mais refusée par le contrat.

12. **Mineurs.** `lib/nouveau/lancement.test.ts` ne fait que figer `false` : le compléter quand l'envoi sera branché (double clic et rechargement = une seule commande). Message « 2 brouillons étaient illisibles, il a été mis de côté » : accorder au pluriel.

Vérifié et correct :
- Double lancement : aucun bouton Lancer aujourd'hui ; `idCommande` est créé une seule fois avec le brouillon et n'est pas modifiable.
- Titre de Will jamais réécrit (seuls les espaces du bord sont retirés par le contrat) ; conseil non bloquant.
- Le livre modèle n'est transmis que si ce style est choisi, avec l'avertissement « jamais cités ». L'interdiction réelle dépendra du moteur.
- Plafond par défaut 60 $, conversion sans flottant, estimation marquée comme telle, double clic à la création protégé, débordement à 390 px testé, aucune couleur bleue relevée, aucun seuil baissé.


**Arbitrage du pilote.**

- Point 1 : en conflit, plus aucun envoi sans un clic.
- Point 2 : changer seulement l'adresse vers `/nouveau/ancien`, aucune assertion retirée.
- Point 6 : retirer les deux fichiers générés.
- Point 10 : cette PR passe AVANT la 31. Clés de papier `5x8`, `5.5x8.5`, `6x9` (PR 18). Source unique des styles = `packages/shared/src/questionnaire/styles.ts` (PR 30, pas encore fusionnée) : branchement après sa fusion, à dire dans la PR. La lecture des Réglages se fera dans la PR 31.
- Autres points : à faire. Le lancement reste non branché (tâche 3.3-b) et l'écran le dit.


## PR 29
Branche : claude/tache-3-8j-langues (tâche 3.8j, Langues). Base comparée : lot-1-clarte et claude/tache-3-8c-coque-console.
Verdict : À CORRIGER

Part propre à 8j : lib/langues-console/{langues.ts,langues.test.ts,shared-pur.ts,NOTES.md}, app/livre/[id]/langues/{page.tsx,vue-langues.tsx}, tests/e2e-ui/langues.spec.ts, lib/navigation.ts (+ test). Le reste vient de 3-8b, de L1 (registre packages/shared/src/langues.ts) et de la tâche 2.1 : non relu ici.
Conformes : aucun bleu, text-base / text-sm (14 px), cases à cocher size-6, calculs de plafond et de titre validés dans preparerAjout, coût inconnu en « non mesuré ».

1. app/livre/[id]/langues/vue-langues.tsx:188-197 et 293-301 : règle 7 non faite. Après envoi, l'écran reste « En attente de prise en compte » ; le bouton « Vérifier et actualiser » appelle verifierEnvoi puis router.refresh() et remet toujours l'état en attente. Jamais « acceptée » ni « refusée avec la raison ». NOTES.md dit « le contrat partagé n'a pas de commandesTraitees », mais 8f la lit (lib/lecture/issue.ts) et CONSIGNES-VAGUE-4 (point 6) l'ajoute à etat.json.
   Scénario : le moteur refuse l'ajout de langue ; l'utilisateur ne le saura jamais.
   Correction : lire commandesTraitees après lireLivre (même logique tolérante que issue.ts, à mutualiser) et afficher acceptée ou refusée + raison.
   Test : unitaire de l'issue (acceptée, refusée avec raison, absente = attente) et e2e correspondant.

2. vue-langues.tsx:87-90, 135, 166 (idPour) : un seul slot d'intention, jamais réinitialisé après issue définitive (succès ou refus). Après un refus par le moteur, relancer le même ensemble de langues réutilise le même identifiant : doublon ou refus silencieux (règle 9 : un identifiant par intention).
   Correction : oublier l'identifiant quand l'issue est connue ; en garder un par intention (ensemble de langues ou mise à jour d'une langue).
   Test : deux envois successifs identiques après issue : deux identifiants ; double clic : un seul.

3. vue-langues.tsx:83 : languesProposees(etat) appelé sans nonPretes, donc la branche « pas encore prête, non sélectionnable » est inatteignable dans l'écran réel ; la consigne 2 n'est que simulée par le test unitaire (NOTES.md : « ensemble vide aujourd'hui »). À dire clairement dans la PR, ou brancher un vrai drapeau « moteur prêt » du registre L1.

4. vue-langues.tsx:84 et 211 : donnée ancienne affichée avec l'heure seule (toLocaleTimeString), sans date ; la règle 11 exige la date. Le titre « Pas d'internet » est aussi utilisé quand la donnée vient du cache en ligne (GitHub injoignable, pas le réseau de l'utilisateur).
   Correction : date et heure complètes ; libellé « GitHub injoignable » pour le cache.
   Test : rendu avec une dernière lecture d'un autre jour : la date apparaît.

5. app/livre/[id]/langues/ : pas de loading.tsx ; état « chargement » absent (règle 11).
   Correction : loading.tsx avec libellé « Chargement des langues… ».

6. vue-langues.tsx : le bouton « Lancer » est désactivé quand aucune langue n'est cochée, donc le message « Choisis au moins une langue » n'est jamais montré ; l'utilisateur ne sait pas pourquoi (accessibilité). Garder le bouton actif et afficher le message, ou lier une aide via aria-describedby.

7. vue-langues.tsx:451 et 535 : empreinte périmée détectée par /relis/i.test(raison) (fragile ; 8f utilise startsWith("Le texte a changé")). Mutualiser avec estEmpreintePerimee de shared/console/lire.ts ou issue.ts.
   Test : raison contenant « relis » sans être une péremption : pas de faux message.

8. apps/studio/package.json : scripts dev et start réordonnés (--hostname / --port) : changement gratuit hors liste autorisée (probablement venu de la fusion 51b5c04). À retirer de cette PR.

9. lib/langues-console/shared-pur.ts : import relatif ../../../../../packages/shared/src/langues (repli documenté pour éviter node:fs côté client). Dette acceptée si notée ; à remplacer par un export client-safe du paquet partagé.

10. tests/e2e-ui/langues.spec.ts : tous les parcours supposent la source factice et la coque de 3.8e, absentes ; fichier non exécutable (dit en tête du fichier). Aucune preuve e2e des règles 7, 9, 11. Le fichier ne contient aucun test hors ligne, ni de test de l'issue du moteur, ni de nouvelle demande après refus. À compléter après 3.8e.

Couverture des branches (seuil apps/studio/**/*.ts = 87 %, mesuré à 86,15 %) : ne pas baisser le seuil. Mesure impossible ici ; branches probablement non couvertes, à ajouter dans lib/langues-console/langues.test.ts (les titres des tests ne les nomment pas) :
 - languesProposees : code déjà présent avec statut a-preparer ; codeCanonique renvoyant null (invalide).
 - preparerAjout : registre statut différent de « trouvee » ; plafond au-dessus de PLAFOND_MAX_CENTIMES ; plafond vide ; doublon de code ; total des plafonds dépassant le maximum.
 - ligneLangue : empreinteLivre null (« non mesuré ») et empreinteFrancaisTraduit null (testés en partie seulement : un seul cas null pour estimationMiseAJourCentimes).
 - preparerMiseAJour : langue absente (l === undefined), empreinteLivre null.
 - courte() : valeurs limites.
 - La logique d'issue de commande, une fois écrite (point 1), en pur .ts dans lib/ pour qu'elle compte dans la couverture.
 - Hérités de 3-8b à vérifier : lib/source/commandes.ts, lib/source/jeton.ts, app/lecture/route.ts.


**Arbitrage du pilote.**

- Points 1 et 7 : reprendre à l'identique `apps/studio/src/lib/lecture/issue.ts` et son test depuis `origin/claude/tache-3-8f-lire` (même chemin, même contenu), et s'en servir. Ne pas écrire une deuxième logique. Si ce module doit changer, le signaler dans le compte rendu au lieu de le modifier.
- Point 3 : brancher sur le registre L1 s'il porte déjà l'information ; sinon le dire dans la PR.
- Point 8 : rendre `apps/studio/package.json` identique à `lot-1-clarte`, sauf si l'écart vient de la PR 13 ou 24 (écoute sur 127.0.0.1) : dans ce cas le garder et le dire.
- Point 10 : serveur dédié dans le test, dossier jetable, source factice. Aucun test sauté.
- Seuil de couverture de 87 % jamais baissé. Autres points : à faire.


## PR 33
Branche : claude/tache-3-8f-lire (tâche 3.8f, Lire et commenter). Base comparée : lot-1-clarte et claude/tache-3-8c-coque-console.
Verdict : À CORRIGER

Part propre à 8f : app/livre/[id]/lire/**, lib/lecture/**, tests/e2e-ui/lire.spec.ts, lib/navigation.ts (+ test). Le reste du diff vient de 3-8b (source GitHub) et n'est pas relu ici.
Rien de bleu, aucun texte sous 14 px (text-sm), aucun dangerouslySetInnerHTML, liens https seulement : conformes (règles 12, 13, 14).

1. lib/lecture/chargement.ts:71 + lib/lecture/commandes.ts:52-76 et 98-123 : le passage est validé contre texteBrut(blocs) (texte rendu), pas contre la source du chapitre.
   Scénario : on sélectionne une phrase qui contient du **gras**, un lien [x](https://…), un {{lexique:…}} ou un paragraphe sur deux lignes. Le passage passe la validation mais n'existe pas tel quel dans le fichier ; la commande "commenter" / "remplacer_phrase" porte un passage que le moteur ne retrouvera pas (la consigne dit « la commande porte le passage exact »).
   Correction : évaluer la sélection contre la source (ou refuser une sélection qui traverse du balisage, avec un message clair), et garder la correspondance rendu/source.
   Test : commandes.test.ts / passage.test.ts avec "**gras**", lien, lexique, paragraphe sur deux lignes ; e2e : sélection d'un passage en gras.

2. app/livre/[id]/lire/page.tsx:102-111 + lecteur.tsx (props) : bouton qui ment. Le bandeau dit « Donnée ancienne … Tu peux lire, pas répondre » quand r.depuisCache, mais depuisCache n'est pas transmis à Lecteur : les trois actions (commenter, remplacer, refaire) restent actives.
   Scénario : GitHub injoignable, copie ancienne affichée, l'utilisateur envoie une commande sur un texte peut-être périmé.
   Correction : passer depuisCache à Lecteur, l'inclure dans actionsPossibles (boutons masqués ou désactivés avec la raison, règles 10 et 11).
   Test : rendu du Lecteur avec depuisCache=true (aucun bouton d'envoi) ; e2e hors ligne.

3. lecteur.tsx:132-144 : Entrée dans un [data-passage] fait preventDefault et sélectionne le bloc ; un lien <a> dans un paragraphe ne peut plus être suivi au clavier (règle 13, clavier complet).
   Correction : ignorer l'événement si event.target.closest("a") ; idem pour Espace.
   Test : e2e clavier : Tab sur un lien du paragraphe puis Entrée ouvre le lien, ne sélectionne pas le bloc.

4. lecteur.tsx:210-211 : occupe = phase "envoi" ou "attente". Tant que la commande n'est pas traitée (peut durer des heures), plus aucune action possible sur aucun passage.
   Correction : ne verrouiller que pendant "envoi" ; l'anti-doublon est déjà porté par l'identifiant d'intention (règle 9).
   Test : après une commande en attente, une seconde sur un autre passage part avec un autre identifiant ; la même, rejouée, garde le sien.

5. lecteur.tsx:109-120 (sondage lireIssue toutes les 30 s) : un résultat illisible ou hors_ligne est ignoré en silence ; l'écran reste « Réponse envoyée » sans date ni état (règle 11 : lecture impossible, donnée ancienne avec sa date).
   Correction : afficher « Lecture impossible » ou « Hors ligne, dernière vérification le <date heure> », sans erreur brute.
   Test : lireIssue renvoyant illisible puis hors_ligne : message et date présents, pas de texte brut.

6. app/livre/[id]/lire/page.tsx (comparaison={null} en dur) + lib/lecture/comparaison.ts : comparerVersions n'est appelée nulle part ; la comparaison avant/après de la consigne n'apparaît jamais, et comparaison.test.ts ne protège rien d'affiché. Soit la brancher (version précédente du chapitre via SourceLivres), soit le dire explicitement dans la consigne et retirer le code mort.
   Test : e2e ou rendu avec deux versions : ajouts et retraits visibles.

7. tests/e2e-ui/lire.spec.ts : tous les parcours du livre GitHub sont test.skip si /livre/ex-termine/lire répond 404 (source factice 3.8e absente de la branche). Seul le test « ancien livre » s'exécute : aucune preuve e2e (passage avec accents, HTML hostile, chapitre non écrit, 390 px, console propre, double clic). Pas de défaut de code, mais la règle 15 n'est pas tenue en l'état ; à dire dans la PR et à rejouer après 3.8e.

8. lib/lecture/soumission.ts : texte et empreinte de la commande viennent du client ; la validation du passage porte sur un texte fourni par le navigateur. L'empreinte périmée reste attrapée par la source (« Le texte a changé… »), donc mineur ; relire le texte côté serveur serait plus sûr.

9. lib/navigation.test.ts : deux assertions affaiblies (toEqual exact remplacé par not.toContain / every disponible). Rétablir un toEqual exact sur la liste des onglets disponibles.

Couverture des branches (seuil apps/studio/**/*.ts = 87 %, mesuré à 86,63 %) : ne pas baisser le seuil. Mesure impossible ici (aucun test lancé) ; les tests de lib/lecture ont l'air étoffés, le manque vient plus probablement de lib/source/* hérité de 3-8b. À couvrir :
 - lib/lecture/blocs.ts : lienSur avec identifiants (user:mdp@) ; liste ordonnée suivie d'une non ordonnée ; balise de lexique sans terme ; encadré sans titre.
 - lib/lecture/chargement.ts : lireIssueDepuis branche hors_ligne (seul « lecture impossible » est testé) ; chapitre non lisible mais présent au sommaire.
 - lib/lecture/issue.ts : commandesTraitees mal formée (non tableau, élément sans identifiant, résultat inconnu).
 - lib/lecture/commandes.ts et soumission.ts : champs trop longs et mauvais types (branches chaine(...)), erreur de commandeSchema non liée au passage.
 - Fichiers hérités de 3-8b à vérifier : lib/source/commandes.ts (refus empreinte périmée l.183, double identifiant), lib/source/jeton.ts, app/lecture/route.ts (tests existants : SVG, PDF/EPUB, 415/404/429, 400).
Commande utile en CI : lire le rapport coverage/ (lcov) et trier par branches non couvertes dans apps/studio/src/lib.


**Arbitrage du pilote.**

- Point 1 : une sélection qui traverse du balisage est refusée avec un message clair, qui propose de choisir une phrase plus courte ou le bloc entier ; le bloc entier envoie le texte source exact.
- Point 6 : brancher la comparaison si la version précédente est accessible par `SourceLivres` ; sinon retirer le code mort et le dire dans la PR.
- Point 7 : serveur dédié dans le test, dossier jetable, source factice. Aucun test sauté.
- Point 8 : relire le texte côté serveur avant de valider le passage.
- Point 9 : rétablir les deux égalités exactes.
- `lib/lecture/issue.ts` garde son chemin et sa signature : la PR 29 le reprend à l'identique.
- Autres points : à faire. Seuil de 87 % jamais baissé.

## PR 32 · 3.8h Amazon (`claude/tache-3-8h-amazon`)

Commit relu : 7fa6b13589a51a5be5741c07c9e1a4ff08510704 (base de comparaison : PR 16 = claude/tache-3-8c-coque-console, 826b3aef). Lecture seule, rien lancé.

**Verdict : CORRECTIONS DEMANDÉES (ne pas fusionner en l'état).** Les 5 premiers points sont bloquants. Aucun calcul d'argent dans la PR (pas de prix, redevance, TVA, impression, arrondi) : le « Prix conseillé » est du texte copié tel quel, donc rien à recouper ; la grille 50 % / 60 % (docs/chantiers/2026-12-19/fabrication.md) n'est pas utilisée ici. Fichiers de la PR : ses 4 commits propres ne touchent que `amazon/**`, `lib/amazon-console/**`, `amazon.spec.ts` et `navigation(.test).ts` (valeur `disponible`). Les autres fichiers du diff viennent de la fusion de 3.8b et d'une vieille 3.8c.

**Points, du plus grave au moins grave**

1. **L'écran est inatteignable pour un livre GitHub et n'est jamais testé de bout en bout.** `apps/studio/src/app/livre/[id]/layout.tsx:25-26` appelle `enteteLivre(id)` (base locale) et fait `notFound()` pour tout identifiant non cuid ; or `page.tsx` ne sert que les livres GitHub. `tests/e2e-ui/amazon.spec.ts:9-15` l'avoue : seuls les cas « ancien livre » sont joués. Scénario : onglet Amazon `disponible: true` (`navigation.ts:150`), clic sur un vrai livre GitHub = 404. Copie au caractère près, lien refusé, état vide, polling : zéro preuve Playwright (la consigne exige un fichier Playwright par écran qui vérifie ces preuves). Correction : attendre 3.8e (layout + `lib/source-exemples/`) avant de passer l'onglet à `true`, ou le laisser `false`. Tests : copie (valeur affichée = presse-papiers), `javascript:`, `http:`, `amazon.fr.evil.com` refusés, fiche absente = état vide, sans erreur console.

2. **Le lien « publié » accepte n'importe quelle page Amazon.** `lib/amazon-console/lien.ts:49-51` ne contrôle que le nom d'hôte. `https://www.amazon.fr/`, `/gp/cart`, `/ap/signin` ou le livre d'un autre passent et partent en `declarer_publication` (`commande.ts:22-29`). Scénario : Will colle la page d'accueil, le moteur note « publié » alors que rien n'est en vente. Correction : exiger un chemin produit (`/dp/<ASIN>` ou `/gp/product/<ASIN>`, ASIN de 10 caractères) et le dire dans le message. Test : `https://www.amazon.fr/` refusé, `https://www.amazon.fr/dp/B0XXXXXXXX` accepté. La liste de 15 domaines (`lien.ts:8-24`) n'a aucune source dans docs/ : à signaler « non sourcé ».

3. **Le résultat d'une commande est perdu au rechargement, et le formulaire reste verrouillé après un refus du moteur.** `publie.tsx:37` : `useRef(idCommande)` garde le premier identifiant ; `page.tsx:155` en crée un nouveau à chaque affichage. Après F5 : le formulaire est vide et actif, `statutCommande(..., id.current)` cherche un identifiant inconnu, donc ni « en attente » ni « acceptée » ni « refusée » ne s'affichent plus, et rien ne dit qu'un lien a déjà été envoyé. Will peut renvoyer : nouvel identifiant, donc deuxième commande (la déduplication de `source/commandes.ts` ne joue que sur le même identifiant ou le même contenu dans une fenêtre courte). Inversement, `publie.tsx:45,112,129` : la phase reste `envoyee` même quand `traitee.statut === "refusee"` ; champ et bouton restent désactivés, il faut recharger sans qu'aucun texte le dise. Correction : si une commande traitée `declarer_publication` existe dans `commandesTraitees`, l'afficher (statut + date) et ne proposer le formulaire qu'après refus, avec un NOUVEL identifiant remis à zéro explicitement après un refus. Tests : refus moteur puis nouvel essai avec identifiant différent ; rechargement après envoi.

4. **Identifiant d'intention possiblement partagé entre langues (À VÉRIFIER).** `publie.tsx:37-41` : l'identifiant, le lien saisi et la phase sont des états locaux sans `key={langue}` (`page.tsx:287`). Si Next ne remonte pas la page au changement de `?langue=` (je n'ai pas pu le vérifier sans lancer), l'envoi de la fiche anglaise réutilise l'identifiant de la française ; `source/commandes.ts` (règle « déjà connue : on rend le résultat connu, sans rien renvoyer », ~l.150) répond alors comme si c'était envoyé alors que la déclaration anglaise n'est jamais partie, et le champ reste désactivé. Correction : `key={`${livre}-${langue}`}` sur `FormulairePublie`. Test Playwright : envoyer en `fr`, passer en `en`, vérifier champ vide, actif, identifiant différent.

5. **Donnée en cache montrée sans désactiver ni copie ni envoi.** `page.tsx:160-168` affiche seulement un bandeau quand `depuisCache`. `BoutonCopier` (`champ-copiable.tsx:46-60`), les téléchargements (`page.tsx:259`) et `FormulairePublie` restent actifs : Will peut copier dans KDP une fiche périmée alors que le moteur en a écrit une nouvelle, et déclarer une publication contre un état ancien. Les statuts de commande lus dans `commandesTraitees` du cache peuvent aussi être périmés. De plus, le bandeau n'existe que dans l'état `pret` (`sans_fiche` / `fiche_illisible` venant du cache n'en ont pas). Correction : boutons Copier et Enregistrer désactivés (avec une phrase) tant que `depuisCache`, ou au minimum la date à côté de chaque Copier. Test : source factice en cache, boutons `disabled`.

6. **« Catégories : il en manque » faux d'après docs/.** `fiche.ts:78-84` fixe `attendu: 3` ; `vue.ts:32-34` affiche en gras rouge « il en manque N » pour 1 ou 2 catégories. docs/chantiers/2026-12-19/fabrication.md (ligne « Titre, catégories ») dit « 3 catégories **maximum** ». Pour les mots-clés (7), docs/13 et checklist.ts disent bien 7. Correction : pour les catégories, « 2 catégories sur 3 au plus », alerte seulement au-dessus de 3. Test dans `vue.test.ts`.

7. **Découpage des catégories et mots-clés sur la virgule.** `fiche.ts:114` : sur une ligne unique, sépare aussi sur `,` et `;`. Une catégorie KDP contient souvent une virgule (« Santé, forme et diététique ») : elle est coupée en deux, les compteurs sont faux (« 4 catégories sur 3 : 1 de trop ») et les boutons Copier copient des morceaux. Le format réel écrit par le moteur n'est défini nulle part dans le dépôt (aucun producteur de `fiche-fr.md` trouvé ; seule la maquette `donnees.js:53` donne « a · b · c ») : le format de la fiche est donc deviné. Correction : ne séparer que sur `·`, `|`, saut de ligne ; ajouter une section du format dans CONSIGNES ou dans `etat.ts`. Test : catégorie avec virgule gardée entière.

8. **Une ligne `## ` dans un champ coupe le texte en silence.** `fiche.ts:122-123` : toute ligne commençant par `## ` ouvre une section. Une description contenant un intertitre Markdown voit sa fin déplacée dans une carte « autre-1 » : le champ Description copié est tronqué sans alerte (la consigne : « Aucun texte coupé en silence »). Correction : signaler les sections « autre » inattendues par un avertissement visible, ou lire le format `##` seulement pour les noms connus. Test : description contenant `## Extrait` reste intégrale.

9. **Texte de KDP Select affiché comme un fait, non sourcé.** `declarations.ts:28` : « 90 jours », « Kindle Unlimited », « Kobo ou Google Play ». fabrication.md classe KDP Select « Supposé, non vérifié » ; seul docs/99 annexe l. 421 cite « 90 jours ». Épreuve papier : « Obligation non établie » (même fichier) mais le texte (`declarations.ts:34-36`) la présente comme étape à faire. Correction : ajouter « à vérifier sur la page d'aide d'Amazon » ou retirer le chiffre. Incertain : je n'ai pas relu la page KDP.

10. **Déclaration IA : l'écran ne prépare rien alors que docs/ dit « Outil prépare, Will coche ».** `declarations.ts:21` renvoie Will au formulaire sans rappeler que texte, images et traduction du livre sont générés par BookForge (fabrication.md : obligatoire « même retouchés »). Risque : Will répond « non » par défaut. Correction : une ligne « Ce livre est écrit par l'IA : réponds oui pour le texte, … » (à valider par Will). Faible.

11. **Empreinte des fichiers toujours « non mesuré » avec la branche telle quelle.** Le contrat de cette branche (`packages/shared/src/console/etat.ts:221`, version 3.8b) a `fichierSchema = {nom, chemin}` strict : pas d'empreinte, donc `fichiers.ts:31` donne toujours `null` ; la consigne 2 (« avec empreinte ») n'est pas tenue. Sur `origin/lot-1-clarte` le champ existe et est obligatoire ; de même `commandesTraitees` est absent du contrat de la branche (grep vide), d'où le cast `page.tsx:154` `(etat as { commandesTraitees?: unknown })`, qui masquera un renommage futur. Correction : rebaser sur lot-1-clarte, supprimer le cast, rendre `empreinte` non nulle dans `fichiers.ts`.

12. **Pas de suite après 30 relances.** `publie.tsx:46-57` : 30 × 20 s = 10 min, puis plus rien, aucun texte « actualise la page » : « Envoyé. En attente de prise en compte. » reste affiché indéfiniment.

13. **Deux onglets.** Deux onglets ouverts sur le même livre ont chacun leur identifiant ; chacun n'affiche que le statut de sa propre commande (voir 3). Aucun test. Faible.

14. **Titre non rapproché du livre.** La fiche n'est pas comparée à `etat.titre` : docs/ dit « titre identique à la couverture ». Le titre n'est jamais réécrit (bon), mais un écart reste invisible. Faible, suggestion.

15. **Branche en retard sur la PR 16.** Le diff 3 points `826b3ae...7fa6b13` montre que la branche n'a pas les 3 derniers commits de 3.8c (`global-error.tsx`, menu mobile, `charte.test.ts`) ; fusion dans lot-1-clarte = conflits (`charte.test.ts`, `coque-menu.tsx`, `frontiere-erreur.tsx`, `globals.css`, `coque.spec.ts`). À rebaser avant relecture finale.

**Couverture (seuil 87 %) : non mesurée, branches probablement non couvertes**
Aucun test lancé. `vitest.config.ts` ne mesure que `apps/studio/src/lib/**/*.ts` ; les `.tsx` (publie, page, coches, copier) ne comptent donc pas, et la seule garde est Playwright (voir 1). Branches de `lib/amazon-console` sans test visible dans les noms de tests : `etat-commande.ts:22` (`le` non texte), `:15` (liste absente), `charger.ts:69` (langue inconnue → `fr`), `fiche.ts:164` (cas `lues.length === 0` seul), `vue.ts:29` (singulier « catégorie »), `lien.ts:49` (point final dans l'hôte), `fichiers.ts:27` (chemin avec `\\`). Incertain : à confirmer par `vitest --coverage`.

**Vérifié correct (pour mémoire)**
Pas de bleu ; tutoiement ; `text-sm` = 14 px ; pas de `dangerouslySetInnerHTML` ; le texte du livre s'affiche en `whitespace-pre-wrap` ; copie sans modification hors retours Windows et lignes vides en tête/queue ; limites : seuls titre et sous-titre (200, `kdp-kit.ts:97-111`) sont donnés comme confirmés, les autres « à confirmer » ; dépassement dit « Amazon coupera la fin », cohérent avec `kdp-kit.ts:94` ; rien n'est coché d'avance ; aucune phrase « publié » avant `acceptee` ; `javascript:`, `http:`, `user@`, port et faux domaines refusés (`lien.ts:43-51`) ; aucun appel direct à GitHub.

**Arbitrage du pilote.** Les points 3 à 13 et 15 sont à faire, avec les précisions ci-dessous ; seuil de 87 % jamais baissé.

- Ordre : fusionner d'abord `origin/lot-1-clarte`, puis `origin/claude/tache-3-8c-coque-console` (PR 16), puis `origin/claude/tache-3-8e-suivi` (PR 25) si elle contient la mise en page des livres GitHub. Retirer le cast et lire `commandesTraitees` et l'empreinte du contrat commun (points 11 et 15).
- Point 1 : l'onglet reste `false` tant qu'un livre GitHub donne une page introuvable. S'il s'ouvre après la fusion de la PR 25, il passe à `true`. Dans les deux cas, un fichier Playwright à serveur dédié et source factice joue la copie, les liens refusés, la fiche absente et le changement de langue. Aucun test sauté.
- Point 2 : exiger un chemin produit avec un identifiant de 10 caractères, y compris `/<titre>/dp/<identifiant>`. La console ne peut pas savoir si le livre est celui de Will : le dire dans le texte d'aide.
- Point 3 : le dernier `declarer_publication` de cette langue est affiché après rechargement, avec son état. Nouvel essai seulement après un refus, avec un nouvel identifiant.
- Point 5 : donnée en cache = copie, téléchargement et envoi désactivés, avec la raison écrite.
- Point 6 : les catégories sont « 3 au plus », les mots-clés restent 7.
- Point 7 : séparer sur `·`, `|` et le saut de ligne. Écrire le format de la fiche en commentaire en tête de `fiche.ts` : le moteur s'y alignera.
- Point 9 : garder l'explication, retirer le chiffre de 90 jours, écrire « à vérifier sur la page d'aide d'Amazon ». L'épreuve papier est un conseil, pas une obligation.
- Point 10 : une ligne de rappel, « Ce livre a été écrit avec une IA : indique-le pour le texte, et pour les images ou la traduction si c'est le cas ». Rien n'est coché d'avance.
- Point 14 : avertissement visible si le titre de la fiche diffère de celui du livre. Le titre n'est jamais modifié.

## PR 25 · 3.8e suivi (`claude/tache-3-8e-suivi`)

Commit relu : d843a1cec983da289dc34982a0d76b83fc15fffa (branche claude/tache-3-8e-suivi, base lot-1-clarte). Lecture seule, rien lancé.

**Verdict : À CORRIGER avant fusion** (points 1 à 3 bloquants).

Note : la branche est plus ancienne que `lot-1-clarte`. Le contrat `commandesTraitees` (etat.ts, MAX_COMMANDES_TRAITEES = 200) y existe mais pas dans la branche. Après rebase, la non-lecture ci-dessous reste entière.

### 1. Action jamais suivie jusqu'à son issue (`commandesTraitees` non lue) : bloquant
- `apps/studio/src/lib/livres/utiliser-envoi.ts:31-39` : `en_attente` est terminal, aucune revérification. `lib/livres/actions.ts:18` (`verifierLaCommande`) n'est appelée nulle part. `git grep commandesTraitees apps/studio` : aucun résultat.
- Scénario : Will clique « Arrêter » ou fixe un plafond que le moteur refuse. L'écran reste sur « réponse envoyée » (`formulaire-accord.tsx:40`), boutons désactivés (`actions-suivi.tsx:77,91,129-134`), jusqu'à ce qu'il quitte la page. Le refus n'est jamais montré.
- `suivi/page.tsx:106` : `livreEnCours={e.etat === "en_cours"}`, et `accord/page.tsx:97` : `livreEnCours={false}`. Après « Reprendre » (livre arrêté) ou un accord, aucun rafraîchissement automatique.
- Correction : lire `commandesTraitees` de l'état actualisé, rapprocher par identifiant de commande, passer `en_attente` vers acceptée ou refusée (avec la raison), et activer l'actualisation tant qu'une commande est en attente.
- Test : source factice qui refuse (puis accepte) la commande après coup ; vérifier « refusée + raison » ou « prise en compte » à l'écran, et boutons de nouveau actifs.

### 2. Identifiant d'intention jamais remis à zéro : bloquant
- `utiliser-envoi.ts:18` : `useRef(identifiant)` fixe pour la vie du composant.
- Scénario : plafond 60 $ envoyé (`envoyee`), puis Will saisit 80 $ sans quitter la page. Même id, contenu différent : le serveur répond `deja_envoyee` (`lib/source/commandes.ts:150-151`) et le nouveau plafond est ignoré en silence. Idem après `incertaine` : `envoi.ts:48` dit « Tu peux réessayer » mais un contenu modifié avec le même id est avalé.
- `formulaire-accord.tsx:301` : `ids.parties[p.cle] ?? ids.revoir` peut faire partager un id entre deux commandes.
- Correction : nouvel identifiant à chaque nouvelle intention (contenu différent ou issue obtenue) ; conserver le même seulement pour un nouvel essai strictement identique après `incertaine`.
- Test : envoyer, attendre l'issue, modifier le contenu, renvoyer : la source reçoit deux commandes aux ids distincts.

### 3. Remarque effacée trop tôt, jamais effacée ailleurs
- `formulaire-accord.tsx:187-189` : `effacerRemarque` dès `en_attente`, avant l'acceptation. Si le moteur refuse (empreinte périmée côté moteur), la saisie locale est perdue.
- `RevoirPartie` (l.115-118) ne l'efface jamais : une remarque obsolète peut revenir.
- Correction : effacer à l'issue « acceptée » seulement (dépend du point 1).
- Test : refus après attente, rechargement : la remarque est encore là ; acceptation : elle disparaît.

### 4. Donnée en cache : date affichée mais boutons actifs
- `actualisation-ecran.tsx:70` affiche « Donnée ancienne… », mais `ActionsSuivi` ne reçoit ni `horsLigne` ni `depuisCache` (`suivi/page.tsx:83-96`) ; `formulaire-accord` laisse « Oui, continue » actif sur un texte du cache.
- Scénario : hors ligne, Will accorde sur un sommaire vieux de plusieurs heures. Le moteur recontrôle l'empreinte, mais l'écran ne l'a pas prévenu.
- Correction : désactiver les actions (ou avertir clairement) si `depuisCache`.
- Test : e2e source en cache : boutons désactivés, date visible.

### 5. Livre illisible ignoré en silence en production
- `lib/livres/serveur.ts:51` : `"listerIllisibles" in s` n'existe que sur la source d'exemples. La vraie source n'en expose pas.
- Scénario : tous les livres du dépôt ont un `etat.json` invalide : `mes-livres.tsx:102` affiche « Aucun livre pour l'instant ».
- Correction : faire remonter les états invalides depuis la source GitHub et les afficher.
- Test : source GitHub simulée avec un état invalide : une ligne « livre illisible ».

### 6. Message trompeur à la lecture échouée
- `suivi/page.tsx:72` et `mes-livres.tsx:54` passent `lueLe={new Date().toISOString()}` : « Dernière lecture <maintenant> » alors que la lecture a échoué.
- Correction : passer la vraie date de dernière lecture réussie, ou rien.

### 7. Origine du livre
- `suivi/page.tsx:47`, `accord/page.tsx:41` : `origineLivre` = « invalide » est traité comme « Ancien livre » (message faux). Un livre GitHub dont l'id ressemble à un cuid (`^c[a-z0-9]{24}$`) serait pris pour un ancien livre. Incertain en pratique (les ids console passent par `identifiantSchema`).

### 8. Deux onglets
- Chaque onglet génère ses ids ; l'onglet 2 reste sur « reçue » alors que le moteur refuse (empreinte périmée). Conséquence du point 1, pas de défaut distinct.

### 9. Périmètre et tests
- Hors liste autorisée : DECISIONS, PROGRESS, `navigation(.test).ts` (seule `disponible` change, toléré) ; `lib/source/{chemins,types-fichier}.test.ts` (déjà dans 3-8b).
- Ports e2e : `mes-livres.spec.ts` (4795, PR25) et `couverture.spec.ts` (4795, PR35) : collision si les deux sont fusionnées et exécutées en parallèle. Non vérifié : `workers` / `fullyParallel` de `playwright.config.ts`.
- Les specs de PR25 n'ont pas de skip lié à des variables (ports par défaut).
- Le test e2e « plafond : refus du moteur affiché » (`suivi.spec.ts:162-175`) passe parce que la source factice refuse en synchrone ; il ne couvre PAS le refus tardif (point 1).

### 10. Texte
- Rien à signaler dans les fichiers propres de PR25 (`text-sm` = 14 px, pas de bleu ni de vouvoiement). Les `text-xs` et « vous » viennent de `ancienne-bibliotheque.tsx` (code antérieur déplacé).

### 11. Couverture 87 % (non vérifié)
Seuil `vitest.config.ts:181` : branches 87 (inchangé, ne pas le baisser). Je n'ai pas lancé la mesure. Branches probablement non couvertes, par lecture seulement : `actualisation.ts` (hors ligne), `envoi.ts` (`incertaine`), `accords.ts` (livre fini avec défauts). Les `.tsx` ne sont pas comptés (le calcul porte sur `apps/studio/src/lib/**/*.ts`).

**Arbitrage du pilote.** Tous les points sont à faire, avec les précisions ci-dessous ; seuil de 87 % jamais baissé.

- Ordre : fusionner d'abord `origin/lot-1-clarte`, puis `origin/claude/tache-3-8c-coque-console` (PR 16).
- Point 1 : reprendre à l'identique `apps/studio/src/lib/lecture/issue.ts` et son test depuis `origin/claude/tache-3-8f-lire` ; ne pas écrire une deuxième logique. L'actualisation reste active tant qu'une commande est en attente, avec une borne ; après la borne, l'écran propose d'actualiser.
- Point 2 : même identifiant seulement pour un nouvel essai strictement identique après « incertaine ». Contenu changé ou issue obtenue = nouvel identifiant. Jamais un identifiant partagé entre deux commandes.
- Point 3 : effacer la remarque gardée seulement à l'issue « acceptée », y compris dans `RevoirPartie`.
- Point 4 : donnée en cache = actions désactivées, avec la raison écrite.
- Point 5 : ne pas modifier `lib/source/`. La fonction qui rend aussi les livres non lus arrive avec la PR 31. Ici, retirer la détection `"listerIllisibles" in s` si elle ne sert qu'aux exemples, ou la garder typée et le dire dans la PR. Le branchement réel se fera après la PR 31.
- Point 7 : origine invalide = message d'erreur propre, jamais « Ancien livre ».
- Point 9 : les ports 4795 à 4797 restent à cette PR. Ajouter un test du refus tardif du moteur, pas seulement du refus immédiat.

## PR 35 · 3.8g schémas et couverture (`claude/tache-3-8g-schemas-couverture`)

Commit relu : 9b102baca0673de48cbeb0efc09c6042923c1da7 (branche claude/tache-3-8g-schemas-couverture, base lot-1-clarte). Lecture seule, rien lancé.

**Verdict : À CORRIGER avant fusion** (points 1 à 3 bloquants).

Note : branche plus ancienne que `lot-1-clarte` : `commandesTraitees` existe dans le contrat mais pas dans la branche.

### 1. Dépendance cachée à la PR 25 : bloquant
- Le `layout.tsx` de `livre/[id]` dans cette PR est l'ancien : `enteteLivre(id)` en base, puis `notFound()` si null. La lecture des livres de la console (`EnteteLivreConsole`, `origineLivre`) vient de la PR 25.
- Les specs de cette PR (`schemas.spec.ts`, `couverture.spec.ts`) attendent un statut 200 (« le gabarit de livre doit savoir lire un livre de la console ») avec `DATABASE_URL` injoignable.
- Scénario : PR 35 fusionnée avant la PR 25 : 404 sur tous ses écrans, e2e rouge. Aucune mention dans DECISIONS.
- Correction : fusionner la PR 25 d'abord (rebaser), ou le dire dans DECISIONS et la description.
- Test : e2e sur main après fusion de la seule PR 35 (ordre inverse).

### 2. Envoi « À refaire » : `incertaine` présentée comme reçue
- `schemas/actions.ts:42-45` : si `envoyerCommande` rend `incertaine`, `verifierEnvoi` est appelé et tout statut non `refusee` devient `attente`. L'écran dit « Réponse envoyée… en attente de prise en compte » alors que l'envoi est incertain.
- Correction : conserver l'état `incertaine` (message « pas sûr que ce soit parti, tu peux réessayer ») avec le même identifiant pour le même contenu.
- Test : source dont `envoyer` rend `incertaine` et `verifierEnvoi` ne confirme pas : l'écran affiche l'incertitude et propose de réessayer.

### 3. Aucun suivi jusqu'à l'issue
- `schemas/grille.tsx:189-195` : après `attente`, le formulaire est remplacé définitivement par `ReponseEnvoyee`. Aucune lecture de `commandesTraitees`, aucune actualisation. Un refus du moteur n'est jamais montré ; `a_refaire` n'apparaît qu'au rechargement manuel.
- Même défaut que PR 25 point 1.
- Test : commande refusée après coup : « refusée + raison » visible ; acceptée : schéma marqué « à refaire ».

### 4. Saisie perdue
- `grille.tsx:233-237` : sur empreinte périmée, « Recharger le schéma » est un `<a href="">` : navigation complète, la remarque saisie est perdue, contre la règle 8 (« texte saisi gardé »). Pas de sauvegarde locale non plus à la fermeture de la page.
- Correction : garder la remarque en stockage local (comme `lib/livres/remarque.ts` en PR 25) et la restaurer.
- Test : saisir, empreinte périmée, recharger : la remarque est restaurée.

### 5. Vue « face » à partir de l'image gardée : mauvais côté probable (à confirmer au rendu)
- `couverture/vues-couverture.tsx:56-62` : conteneur `aspect-[3/4] overflow-hidden`, image `h-full w-[200%] max-w-none object-cover object-right`. L'image part du bord gauche du conteneur et `object-position` n'agit qu'à l'intérieur de sa propre boîte : la partie visible est la moitié gauche (4e de couverture) alors que l'alt et la légende disent « moitié droite ».
- Branche `image-face-approx` non couverte par l'e2e (l'exemple a une couverture GitHub).
- Incertain : non rendu. Correction possible : décaler avec `-translate-x-1/2` ou `object-position` sur une boîte à largeur de conteneur ; test visuel Playwright avec une image de moitiés distinctes.

### 6. Vues non rafraîchies après dépôt
- `couverture/depot-actions.ts` : `deposerImage` n'appelle ni `revalidatePath` ni `router.refresh` ; `BlocVues` reçoit `imageGardee` au rendu serveur. Après dépôt, l'onglet peut rester sur « Pas encore d'image ».
- Le test e2e fait `page.reload()` (`couverture.spec.ts` vers l.139), ce qui masque le défaut. À confirmer au navigateur.
- Test : déposer puis vérifier l'onglet SANS rechargement.

### 7. Priorité contradictoire entre vues
- `vues-couverture.tsx:47-54` : `urlFace` (image GitHub) l'emporte sur l'image déposée localement ; la vue dépliée montre l'image déposée. Les deux se contredisent après un dépôt.

### 8. Test e2e non probant
- `schemas.spec.ts`, test « À refaire » : accepte n'importe laquelle des issues « En attente de prise en compte | Le texte a changé | injoignable | Aucune clé | refusée | n'a pas abouti ». Il ne prouve ni qu'une commande est construite, ni qu'un double clic n'en envoie qu'une, ni son contenu.
- Correction : contrôler `commandesRecues()` de la source d'exemples (une seule commande, bon type, bonne empreinte).

### 9. Contrôle d'image superficiel (`lib/couverture-console/controle-image.ts`)
- PNG à en-tête valide et corps quelconque accepté (le test « 12 Mo acceptés » utilise `faussePng`). Pas de limite de pixels (20 000 x 20 000 en 12 Mo : risque mémoire à l'affichage, incertain). Longueur de l'IHDR non vérifiée.
- L'écran dit « conformes » alors que seul le ratio est contrôlé (cotes lues sur la demande par expression régulière).

### 10. Écriture disque sans garde
- `depot-actions.ts:37` lit tout le fichier (`arrayBuffer`) avant de contrôler `fichier.size`.
- `deposerImage` écrit pour n'importe quel identifiant valide, même si le livre n'existe pas ou si sa lecture a échoué (cotes nulles, « non fait » mais image gardée).

### 11. Cache et erreurs d'image
- `schemas/page.tsx` : seul `horsLigne` désactive les actions ; `depuisCache` est daté mais les boutons restent actifs (faible : la source relit en ligne avant d'envoyer).
- Aucun `onError` sur les `<img>` de schémas et de couverture : image illisible = icône brisée sans message « lecture impossible ».

### 12. Deux onglets (incertain)
- Deux onglets envoient deux « refaire » de même empreinte avec des remarques différentes : contenu différent, donc aucun doublon détecté, le moteur pourrait refaire deux fois.

### 13. Périmètre, tests, texte
- Hors liste : `package.json` (`dev` et `start` avec `--hostname`, script `connexion:github`) et `navigation(.test).ts`, hérités de 3-8b et 3-8c : faible.
- Pas de skip dans `couverture.spec.ts` et `schemas.spec.ts`. Port 4795 partagé avec `mes-livres.spec.ts` (PR 25) : collision possible en parallèle (non vérifié).
- Mode exemples : `demanderRefaire` charge l'état d'exemples mais envoie par le vrai `envoyerCommande` ; livre « ex-… » refusé en ligne, risque faible (incertain).
- Texte : `text-sm` (14 px), pas de bleu ni de vouvoiement dans les fichiers propres ; `text-xs` et « vous » viennent de l'ancien écran conservé (`importer.tsx`, `import-actions.ts`, `vues.tsx`).

### 14. Couverture 87 % (non vérifié)
Seuil `vitest.config.ts:181` : branches 87, ne pas le baisser. Je n'ai rien mesuré. Branches probablement non couvertes, par lecture : `controle-image.ts` (`illisible`, `trop_grande`, JPEG `taille<2` et marqueurs RST, `lireJpeg` null), `depot-actions.ts` (échec de `garderImage`, livre non lisible), `schemas/actions.ts` (`incertaine` et `verifierEnvoi`). Les `.tsx` sont exclus du calcul.

**Arbitrage du pilote.** Tous les points sont à faire, avec les précisions ci-dessous ; seuil de 87 % jamais baissé.

- Ordre : fusionner d'abord `origin/lot-1-clarte`, puis `origin/claude/tache-3-8c-coque-console` (PR 16), puis `origin/claude/tache-3-8e-suivi` (PR 25). Cette PR sera fusionnée après la PR 25 : l'écrire dans la description. Pas de test « dans l'ordre inverse ».
- Points 2 et 3 : se servir de `lib/lecture/issue.ts`, repris à l'identique de `origin/claude/tache-3-8f-lire`. « Incertaine » reste affichée comme incertaine.
- Point 4 : garder la remarque avec `lib/livres/remarque.ts` de la PR 25, effacée seulement à l'issue « acceptée ».
- Points 5 à 7 : test Playwright avec une image à deux moitiés de couleurs distinctes, la bonne moitié visible, et les vues à jour après dépôt SANS recharger la page. L'image déposée en dernier l'emporte dans toutes les vues ; l'écran dit laquelle est montrée.
- Point 8 : contrôler la commande reçue par la source factice (nombre, type, empreinte). Une seule issue acceptée par test.
- Point 9 : limite de pixels explicite et longueur de l'en-tête vérifiée, sans nouvelle dépendance. L'écran dit « proportions conformes », pas « conformes ».
- Point 10 : contrôler la taille avant de lire le fichier, et refuser le dépôt pour un livre inconnu ou illisible.
- Point 12 : laissé au moteur ; le noter dans la PR.
- Point 13 : prendre le port 4800 à la place de 4795, et 4801 à la place de 4794 (déjà pris par la PR 36).

## PR 38

Branche : `claude/tache-2-4b-reponse-reutilisee` (2.4-b). Audit « argent » du 20/12. Verdict : À CORRIGER.

1. **Bloquant.** `execute.ts:429-458` et `875-884`, `commands.ts:962` (`resume-run`) et `1049` (`retry-step`) : une réponse refusée ensuite par `controlerStructure` ou par la persistance reste journalisée `ok`. « Reprendre » efface l'erreur : la demande redevient identique, les trois réponses refusées sont relues et le livre reste coincé sans aucun appel. Même effet après une pause de quota ou de plafond (`execute.ts:923`) : une tentative perdue.
   Correction : au refus, marquer la ligne de journal utilisée (`outcome: "refusee"`, sans migration) AVANT `failStep`. Ne pas compter sur le message d'erreur.
   Tests d'intégration avec un E3 trop court : trois refus puis `resume-run`, la passerelle est rappelée ; même test avec `retry-step` ; refus, pause plafond, reprise : la première réponse n'est pas relue.
2. `commands.ts:1048-1049` : `retry-step` sur une étape `done` rend l'ancienne réponse, car l'étape est déjà repassée `pending`. Correction : `retry-step` neutralise les lignes `ok` de l'étape (même marquage). Test : étape `done`, `retry-step`, un appel.
3. `passerelle.ts`, branche `claude-max` : `modelesDuRun` n'est pas transmis, donc deux modèles possibles dans un même livre. Correction : le transmettre. Test : `claude-max` et livre « nouveaux », modèle demandé vérifié.
4. Le câblage des nouveaux modèles n'est pas prouvé : retirer `modelesDuRun` dans `api-key.ts:689` ou `passerelle.ts:179` laisserait les tests verts. Test : `passerelleDuMode("api-key")` avec un faux client et vérification du `model` envoyé ; prouver qu'il rougit sans le câblage.
5. `reponseDejaPayee` refait une validation stricte : une clé en trop, acceptée par la passerelle, fait repayer. Correction : partager la validation de la passerelle. Test : clé en trop, coupure, aucun appel.
6. Le test « échec de structure ou de persistance » écrit `error` à la main, et `apresCoupure` remplace `recoverRun`. Passer par les vrais chemins (`failStep`, commande de reprise, `recoverRun`).
7. `commands.ts:801` : `maxCostUsd` n'est pas transmis aux mises à jour, et un ancien livre sans plafond ne peut pas en recevoir.
8. `garde-depense.ts` (hérité de 2.4-a) : `J1:en:boucle:1` est compté en français. Le plafond de l'anglais ne couvre pas ces juges.

**Arbitrage du pilote.**

- Points 1 à 6 et 8 : à faire dans cette PR.
- Point 5, réponse acceptée après une relance de schéma : non réutilisée, limite écrite dans D-173.
- Point 7 : reporté à 3.3-b, à écrire dans D-173.
- Point 8 : reconnaître la langue dans TOUTES les clés de juges et d'étapes existantes. Un test parcourt les vraies clés produites par `tribunal.ts` et par le plan, en français et en anglais, et échoue si une clé d'une langue traduite est comptée en français.
- Ne pas modifier le reste de `commands.ts` ni de `execute.ts` : 3.5-b les reprend juste après.

## PR 39 · 6.8 format poche (`claude/tache-6-8-format-poche`)

Commit relu : 1acaf8a. Contrôle complet 50553506749 vert, mais il ne mesure pas ce qui suit.

**Verdict : À CORRIGER** (point 1 bloquant).

### 1. Numéro de page trop près du bord : bloquant
- `packages/fabrication/src/formats.ts:73` (`bottomIn: 0.6`) et `packages/fabrication/themes/print.css:27` (folio dans `@bottom-center`).
- Mesure sur rendu réel (Paged.js + Chromium) : encre la plus basse à 0,234 po (5,95 mm) au poche, sous le minimum KDP de 0,25 po (6,35 mm). 5×8 : 0,281 po ; 6×9 : 0,302 po.
- Les tests mesurent l'encre de l'en-tête, jamais celle du folio : un livre refusé par KDP sortirait sans contrôle rouge.

### 2. Poche de plus de 700 pages
- `packages/fabrication/src/print/pdf.ts:1077` : 49 signes par ligne, contrôle « empagement » (50 à 85) rouge. D-174 ne dit pas que le livre ne sort pas.

### 3. Protection des schémas non branchée
- `zoneTexteDuFormat` n'est appelée que par des tests. La chaîne en service raisonne en 6×9 : `packages/visuals/src/postprocess.ts:138`, gabarit `I2-concepteur-schema.md:106`, `apps/worker/src/context.ts:833`, `J18-juge-maquette.md:25`. Un schéma conçu pour 4,95 po est réduit à environ 3,46 po.

### 4. Copie des marges conservée
- `zoneTexteMm` (`packages/visuals/src/modeles/format.ts`) garde des marges en dur ; seuls des tests l'appellent.

### 5. Test des schémas au poche non probant
- `modeles.test.ts` vers 355-378 : tout `TexteTropLongError` est accepté ; si les quatre modèles étaient refusés partout, le test passerait.

### 6. Mineurs
- D-174 et le commentaire de `formats.ts` annoncent 55 / 52 / 50 signes ; rendu réel 55 / 53 / 51, puis 49 au-delà de 700 pages.
- `formats.integration.test.ts` ne vérifie l'absence de contrôle rouge qu'à 120 pages.
- Liste recopiée dans `scripts/lib/livre-github/lancer.ts:27` et `lancer.test.ts:88`.
- Poche absent de `apps/worker/src/fabrication-formats.test.ts:12`.
- Le test « les trois formats d'avant ne bougent pas » ne fige ni les marges du 5,5×8,5 ni `figureMaxIn`.
- `geometry.formats.test.ts` ne compose pas la quatrième avec de vrais textes.
- Estimation des pages indépendante du format (`packages/fabrication/src/pages.ts`, antérieur à la PR) : 99 estimées, 84 réelles au poche, 71 en 6×9 pour 18 000 mots, alors que l'écart toléré est de ±8 (`fabrication.ts:964`).

**Arbitrage du pilote.**

- Point 1 : remonter le folio du poche seul (`bottomIn` ou alignement), vérifié par un rendu réel. Nouveau test, pour les QUATRE formats : encre du folio à 6,85 mm du bord au moins (minimum KDP + 0,5 mm). Ne pas toucher aux trois anciens formats : ils passent ce seuil.
- Point 2 : ne pas relâcher le contrôle. Un livre fait au plus 50 000 mots, donc ce cas n'arrive pas par la console. Message clair si cela arrive (« trop long pour le format poche, choisis un format plus grand »), et l'écrire dans D-174.
- Point 3 : hors de cette PR. Écrire dans D-174 que la protection n'est pas encore effective ; le branchement est ajouté à la tâche 6.2-B2.
- Points 4 et 5 : à faire. Les quatre modèles doivent réellement se dessiner au poche avec un jeu de textes courts.
- Point 6 : tout faire, sauf l'estimation des pages, qui devient une tâche à part (6.10) : la calculer selon le format, et recalculer la couverture si le nombre réel de pages sort de la tolérance.

## PR 41 (6.4-A, pages et QR)

**Arbitrage du pilote.** Un test rouge d'abord pour chaque point. Fichiers de la PR seulement.

1. `juger-pages.ts` : l'absence de `corpsMinPt` ne compte comme « non mesuré » que pour le papier. Test avec un EPUB sans cette mesure.
2. `juger-pages.ts` : un nombre non fini (`NaN`, `Infinity`) vaut « non mesuré », jamais « réussi ».
3. `juger-qr.ts` : comparer des adresses normalisées (`new URL().href`, sans barre finale superflue du chemin) et par comptage : deux QR attendus avec la même adresse doivent être lus deux fois.
4. `juger-pages.ts` : un débordement nul ou négatif ne bloque pas ; une page `blancheVoulue` qui porte de l'encre est signalée.
5. `verifier-lien.ts` : annuler le corps de chaque réponse ; mettre en minuscules les hôtes permis ; HEAD refusé en 403, 405 ou 501 → un essai en GET ; 408 et 429 se réessaient ; courte pause entre essais (injectable dans les tests), `Retry-After` respecté avec un plafond de 10 s.
6. `verifier-lien.ts` : refuser une adresse qui porte un identifiant ou un port, une adresse IP et `localhost`, même si la liste les contient. Test de la redirection de HTTPS vers HTTP.

## PR 42 (COMMUN-A et 5.7-A, orthographe)

**Arbitrage du pilote.** Un test rouge d'abord pour chaque point. Les points 1 à 4 sont prouvés par un script.

1. **Bloquant : rejeu.** `chat` → `chats` rejoué donne « chatss ». L'ancre doit tomber sur des mots entiers (bornes de lettres et chiffres Unicode, accents compris) et une retouche déjà faite doit rester sans effet. Tests de rejeu avec `chat` → `chats`, et avec un ajout de mot en fin d'ancre (`il va` → `il va bien`). La garde vit dans `orthographe.ts` ; `edits.ts` appartient à 3.5-b, ne pas le modifier.
2. Un point après une abréviation ou une initiale (« M. », « Mme. », « Dr. », « J. K. ») n'est pas une fin de phrase : le nom propre qui suit est protégé.
3. Une retouche placée à l'intérieur d'une adresse ou d'un nombre collé du texte est refusée, en regardant le contexte et pas seulement la retouche.
4. Les guillemets droits se comptent par paragraphe ; si leur nombre y est impair, la retouche est refusée dans ce paragraphe. Gérer aussi `„ “ ”` et `‹ ›`.
5. Une retouche dont l'ancre ou le remplacement contient un retour à la ligne est refusée.
6. Négations : ajouter « ni », « aucunement », « nullement ». « Point » n'est pas ajouté (nom courant).
7. `wordCount` : reprendre le compteur de mots déjà utilisé par le moteur ; s'il n'est pas importable, le dire dans la PR.
8. `inspiration.ts` : des textes tous vides donnent « non fait », jamais « réussi ». Unifier les tirets et « œ »/« oe », « æ »/« ae ». « Marc » dans « Marc-Antoine » n'est pas une alerte ; « Jean Paul » et « Jean-Paul » sont le même nom.

## PR 43 (6.5-A et 7.2-A, pages légales et kit)

**Arbitrage du pilote.** Un test rouge d'abord pour chaque point.

1. `declaration-ia.ts` : retirer toute mention d'un contrôle humain (« dirigé, jugé et validé par un humain », « sous direction et supervision éditoriales humaines »). Aucun fait enregistré ne la prouve. La déclaration dit seulement ce qui est généré par IA et ce qui ne l'est pas.
2. `declaration-ia.ts` : accorder chaque phrase (« Images : non générées par IA », « Traduction : non générée par IA »).
3. `page-legale.ts`, `page-sources.ts` : échapper aussi `&` et les débuts de ligne qui deviennent un titre ou une liste (`#`, `-`, `+`, `1.`). Prouver par un essai sur la vraie conversion Markdown du dépôt que le texte affiché reste identique, sans double échappement.
4. ISBN-13 : préfixe 978 ou 979 exigé.
5. `page-sources.ts` : un même fait avec un verdict nul et un verdict rendu garde le verdict rendu ; pour deux faits de même adresse, garder les renseignements présents de l'un ou de l'autre, sans dépendre de l'ordre ; une adresse avec identifiant ou mot de passe n'est jamais imprimée.
6. Papier : l'imprimeur ou le pays d'impression, et la date d'achèvement du tirage, figurent dans `absents` quand ils ne sont pas fournis. Ne pas bloquer (arbitrage D4).

## PR 44 (7.1-A, face seule)

**Arbitrage du pilote.** Un test rouge d'abord pour chaque point.

1. **Bloquant : arrondi.** Une image 5×8 aux cotes exactes (1538×2475) est refusée, car le calcul donne 299,99999999999994. Comparer après arrondi au millième. Test « image exacte acceptée » pour TOUS les formats de `TRIM_FORMAT_IDS`, et `toBeGreaterThanOrEqual(300)`.
2. `assembler-face.ts` : recevoir les dimensions de l'image et appeler `jugerFace` avant d'assembler ; une image refusée n'est jamais assemblée ni recadrée en silence.
3. Contraste du mode « fond sans texte » : reporté à 7.1-B, à écrire dans la description de la PR.
4. `demande-image.ts` : normaliser titre, sous-titre et auteur (espaces, vide = absent) avant l'empreinte ; refuser un retour à la ligne dans ces champs.
5. `demande-image.ts` : « Jean Paul » et « Jean-Paul » sont le même nom interdit.

## PR 45 · 7.1-B0 contrat de la couverture (`claude/tache-7-1b0-contrat-couverture`)

Commit relu : bda9e2d0. **Verdict : conforme.** Texte de D-183 ajouté à DECISIONS.md à la fusion.

## PR 46 · 3.8k anciens livres (`claude/tache-3-8k-anciens-livres`)

Commit relu : 118b9d08. **Verdict : À CORRIGER.** Aucune fuite de fichier, aucune donnée supprimée, aucun conflit.

### 1. Fonctions fermées qui ne lancent rien
- `app/run/[id]/commandes.tsx` et `actions.ts` : plus moyen d'arrêter ou de mettre en pause une écriture en cours.
- `app/livre/[id]/archiver.tsx` : un livre archivé ne peut plus être restauré.

### 2. Import de couverture encore ouvert
- `app/livre/[id]/couverture/import-actions.ts:23-206` écrit un fichier, une ligne et une commande.

### 3. Textes contraires à la lecture seule
- `lib/livres/ancienne-bibliotheque.tsx` : « Elles ont continué », « attend votre validation », « tant que vous ne videz pas la corbeille », « lancez la traduction, depuis son onglet Traduction ».
- `app/livre/[id]/mises-a-jour/page.tsx:20-36` : « compose une commande start-run », renvoi « docs/15 ».

### 4. Test des actions fermées fragile
- `lib/source/anciens-fermes.test.ts` lit le texte des fichiers et ne couvre pas les actions hors liste.

**Arbitrage du pilote.**

- La lecture seule est confirmée : validation d'étape, arbitrage, faits, éditeur, publication, mises à jour, personas et lancement restent fermés. Ces gestes passent par les nouveaux livres.
- Point 1 : remettre « Arrêter » et « Mettre en pause » (jamais « Reprendre », qui relance une dépense), visibles seulement si une écriture est en cours, et « Restaurer » pour un livre archivé. Tests : ces trois gestes marchent, la reprise est refusée.
- Point 2 : l'import reste ouvert (demande de 3.8g). L'écrire dans D-178 comme seule autre exception, et compter les tables avant et après sur tout le reste du parcours.
- Point 3 : reformuler au tutoiement, sans promettre un geste fermé. Un livre qui attendait une validation affiche « en attente, consultable seulement ».
- Point 4 : la liste des actions est lue dans les fichiers `actions.ts` de `app/livre`, `app/run`, `app/personas`, `app/nouveau` ; toute action exportée est refusée ou inscrite dans la liste des exceptions (arrêter, pause, restaurer, import, lecture).
- **Fusion retenue jusqu'à celle de 3.3-b** : tant que le nouveau lancement n'est pas branché, l'ancien reste disponible.

## PR 47 (3.5-b, refus du sommaire et du début)

**Arbitrage du pilote.** Audit Opus sur `849e6193`. Un test rouge d'abord pour chaque point. Aucune migration.

1. **Bloquant : nouveau chapitre 1 jamais jugé.** Après un refus du début, `runChapterTribunal` relit les anciens verdicts (`tribunal.ts:363-398`) et rend « convergé » sans appeler les juges. Dans la transaction du refus, écarter les verdicts du chapitre 1 de ce run en renommant leur `targetId` (`chapitre:1:refus:<n>`), sans rien effacer, `humanOverride` compris. Vérifier d'abord tous les lecteurs de `Verdict` (worker, `apps/studio/.../donnees.ts`, rapport de qualité) : aucun ne doit compter ces verdicts écartés ni planter. Neutraliser aussi les réponses des passes `W1/W2/W3:chapitre:1:boucle:*`. Test : refuser le début, dérouler jusqu'au tribunal, les juges sont rappelés et un ancien refus arbitré ne vaut plus.
2. **Réponse refusée resservie.** `rejouerEtapes` neutralise les réponses `ok` de toutes les clés remises en attente, dans la même transaction (même fonction que `retry-step`). Test avec `reutiliserReponses: true` : refus « X », retrait de X, le sommaire refusé ne revient pas.
3. **Commande rejouée.** Chercher l'identifiant `<commandId>:` dans les remarques de TOUS les runs du livre, avant de choisir la porte ; s'il y est, répondre « déjà pris en compte » sans rien refaire. Hors porte finale, si un run complet est actif, refuser sans l'annuler et sans lancer d'`update-chapter`. Tests : commande rejouée après la transaction, avec et sans `targets` ; second clic pendant la réécriture.
4. **Étape I1 (directeur artistique)** : l'ajouter aux étapes remises en attente après un refus du sommaire ou de la promesse. Test : I1 `done` avant le refus redevient `pending`.
5. `dag.ts` : une étape remise en attente ne part pas si un de ses ancêtres est `failed` ou `skipped`, seulement quand cela ne change rien à un run ordinaire (test d'un run ordinaire inchangé).
6. Avec l'accord du début actif, les étapes `MOULE:*:chapitre:1` attendent `CHECKPOINT-DEBUT`. Sans l'option, plan identique à l'ancien (test d'égalité existant à garder vert).
7. `persist.ts` : ne retirer des termes non approuvés que si le glossaire reçu n'est pas vide ; retrait et ajouts dans une seule transaction.
8. `remove-remark` : contrôle « étape en cours » dans la transaction, avec le même verrou sur le run que le refus.
9. Noms d'inspiration : « à la manière de Marc Dupont » dans `inspiredBy` doit aussi arrêter « Marc Dupont ». Extraire les suites d'au moins deux mots à majuscule, en plus du texte entier ; pas d'alerte sur un mot seul. Si l'extraction crée de fausses alertes dans les tests existants, le dire dans la PR au lieu de forcer.
10. `docs/06` : ajouter `CHECKPOINT-DEBUT` et l'exception `done → pending`. Compléter D-182.

## PR 47, second passage

**Arbitrage du pilote.** Les dix premiers points sont faits. Il reste ceci, avec un test rouge avant chaque correction.

1. **Refus venu d'une autre édition** (`apps/worker/src/commands.ts`, juste avant `refuserAuPoint`). Le run attend à CHECKPOINT-1 ou à CHECKPOINT-DEBUT, mais le refus vise une AUTRE édition du même livre : le code continue aujourd'hui vers le chemin du livre fini, annule le run et lance un `update-chapter` payant. Répondre `failed`, avec un message clair, sans rien changer. Test : le run garde son état, aucun run ni aucune commande n'est créé.
2. **Plan partiel et accord du début** (`packages/shared/src/pipeline/plan-partiel.ts`, `porteUneDonnee`). Les arêtes `TRIBUNAL:chapitre:1 → CHECKPOINT-DEBUT → …` passent pour des données : reprendre le chapitre 1 seul réécrit et fait payer le chapitre 2. Rendre `false` quand `depuis` ou `vers` est `CHECKPOINT-DEBUT`. Tests : `update-chapter` [1], puis `refresh-facts` sur le chapitre 1, donnent le même plan avec et sans `checkpointTrial`, et aucune étape restante n'attend une étape absente.
3. **Onglet Qualité vide après un refus** (`chargerQualite`, `donnees.ts`) : le choix du run (`verdicts: { some: {} }`) exclut aussi les cibles « :refus: ».
4. **Nom précédé d'un mot à majuscule** (`packages/shared/src/inspiration.ts`) : « Comme Marc Dupont » doit aussi donner « Marc Dupont » (suite sans son premier mot, quand elle compte au moins trois mots).
5. **Retrait d'une remarque** : le test de `remove-remark` prend un verrou que le vrai `claimStep` ne prend pas. Ne pas changer `claimStep` ; renommer le test pour qu'il dise ce qu'il prouve, et noter la fenêtre restante dans D-182.

## PR 48

**Arbitrage du pilote.** Deux relectures : non fusionnable en l'état. Les quatre premiers points ont été revérifiés dans le code. Test rouge avant chaque correction, un commit par point. Cet arbitrage l'emporte sur `CONSIGNES-VAGUE-5.md` § 3.1. Aucune migration.

1. **Le relais doit vraiment reprendre.** `echeance` est un arrêt dur : le run passe en `paused_user`, et le passage suivant ne fait rien.
   - Ajouter le motif `commande_en_attente` à `MotifGarde` (`packages/llm`) et l'utiliser dans `garde-livre.ts` à la place de `echeance`.
   - Retirer `echeance` de `MOTIFS_ARRET_DUR` (`apps/worker/src/arret-argent.ts`) et ne pas y mettre `commande_en_attente` : ces deux motifs donnent `paused_quota`. `plafond`, `plafond_absent` et `modele_sans_prix` restent des arrêts durs.
   - La raison enregistrée commence par un code fixe (une constante par motif, dans un seul module) ; le code est lu par égalité de préfixe, jamais par recherche de mots.
   - Test d'intégration avec la VRAIE garde (`creerGardeLivre`) et une horloge simulée : passage 1 arrêté par l'échéance, passage 2 qui finit le livre ; aucune tentative perdue, aucun appel payé deux fois.
2. **Arrêter et Reprendre doivent agir.** Aujourd'hui `paiement` est vide et le job finit vert sans rien faire.
   - `arreter` : étape à part, sans aucun secret.
   - `reprendre` et relais : `paiement` lu dans le bref enregistré du livre par une étape sans secret de la tâche `ecrire`, après les migrations (et, en 3.2-b, après la restauration), puis `verifierPaiement`.
   - Paiement introuvable, ou aucune étape d'écriture exécutée : le job ÉCHOUE avec un message fixe. Jamais un job vert qui n'a rien fait. Test sur le YAML.
3. **La commande ne doit plus apparaître dans les journaux.** GitHub imprime les variables `env:` d'une étape `run:`. Retirer `COMMANDE` de tous les `env:` ; le script lit `inputs` dans le fichier `GITHUB_EVENT_PATH`. La règle devient : aucune entrée dans un `run:` NI dans un `env:`, sauf `passage` après validation. Test : le YAML ne contient `inputs.commande` que dans `run-name` et `concurrency`, et seulement pour `.livre` et `.id`.
4. **« Arrêter » est une pause, pas une fin.** Remplacer `cancel-run` par `pause-run` : le run finit en `paused_user`. Un run déjà en `paused_quota` passe aussi en `paused_user`. Test : arrêter puis reprendre continue le MÊME run, sans repayer.
5. **Reprendre après un échec** : transmettre le `runId` du dernier run du livre, pour `reprendre` comme pour `arreter`.
6. **Doublon et demande sans effet.**
   - Un passage ne compte comme doublon que si un passage de numéro (`databaseId`) INFÉRIEUR porte le même nom et n'a pas échoué avant d'appliquer la commande. La preuve finale reste la ligne `CommandQueue`.
   - La sonde ignore les passages en attente qui portent le nom de la commande en cours.
   - Les passages d'un même livre étant en série, une ligne `CommandQueue` restée `processing` est orpheline : elle est rejouée.
   - Une demande en double, refusée ou sans effet ne laisse jamais le livre figé : si le run est en `paused_quota` avec le code `echeance` ou `commande_en_attente`, le passage continue l'écriture. S'il est en `paused_user`, ou en pause pour une autre raison, il n'écrit rien.
   - Seule une commande illisible, ou d'un livre invalide, fait échouer `preparer`.
7. **`passage` réservé au relais** : si `passage` dépasse 1, exiger `github.actor == 'github-actions[bot]'` et `github.run_attempt == 1` ; sinon refus.
8. **Relais** : étape à part, APRÈS l'écriture, sans aucune clé, commandée par une sortie de l'étape d'écriture. Commande transmise par l'entrée standard (`gh workflow run --json`), trois essais, erreur réduite à un code ; jamais `error.message` de `gh`. Relais impossible : issue `panne`, message fixe, livre reprenable.
9. **Journaux par liste blanche** : identifiants, clés d'étape, statuts, compteurs, codes. Jamais un message d'erreur brut de Prisma, de zod ou du modèle, ni `pausedReason`. Le journal remis à `driveRun` passe par ce filtre. Test avec un texte témoin dans une erreur.
10. **Forfait** : la garde (échéance, demande en attente) entoure aussi les appels en mode forfait. Le message d'une fenêtre fermée ne dit pas « Crédits épuisés ». Le motif mémorisé est remis à zéro au début de chaque étape. `GH_TOKEN` est retiré de l'environnement du processus lancé par le SDK.
11. **Heure de départ** prise à la toute première étape de la tâche `ecrire`, avant l'extraction du code.
12. **Arrêt forcé** : attendre la fin du pilotage au plus 30 secondes avant de fermer la base, sans rejet non géré.
13. **Noms de tests honnêtes** : « l'arrêt demandé met le run en pause utilisateur » doit le prouver ; « arrêt forcé : sauvegarde puis relais » ne doit pas promettre une sauvegarde absente. Ajouter les trois fichiers de test de 3.1 à `exigences` de `gate.yml`.
14. **D-184** : noter que les quatre empreintes d'actions ont été vérifiées, et ce qui reste à faire avant tout vrai livre : commit de départ gardé d'un passage à l'autre et base sauvegardée (3.2-b), empreinte et plafond contrôlés dès la première tâche (3.3-b), environnement `livres` limité à `main` créé AVANT d'y poser une clé, aucune clé au niveau du dépôt.

La branche `claude/livre-yml-vers-main` n'est pas à toucher : le pilote la refera.

## PR 48, second passage

Relecture Opus de `c29167f3`. La base est déjà fusionnée dans la branche. **Arbitrage du pilote** : tout ce qui suit est à faire, test rouge d'abord, un commit par point.

1. **Bloquant : le relais ne part jamais.** `scripts/lib/ecrire-livre/relais.ts` envoie `{"inputs":{…}}` à `gh workflow run --json`, qui attend un objet PLAT de textes (`gh workflow run --help` : `echo '{"name":"scully"}' | gh workflow run triage.yml --json`). Envoyer `{"commande":"…","passage":"2"}`. Le test actuel fige le mauvais format : le corriger, et exiger que chaque valeur soit un texte et que chaque clé soit une entrée `workflow_dispatch` déclarée dans `livre.yml` (lue dans le fichier).
2. **Livre figé en `running`.** Quand la coupure vient de la sonde (`attente`) ou de la limite d'étape (`etape`), poser la pause `paused_quota` avec le motif `commande_en_attente` ou `echeance`, AVANT d'envoyer le relais. De plus, un run trouvé `running` au début d'un passage est orphelin (un seul passage par livre) : une demande en double ou sans effet le continue, comme une pause de relais. Le test « run qui tourne → n'écrit rien » décrit l'ancien choix : le remplacer par le nouveau comportement. Garder la preuve que `paused_user` n'est jamais repris par une demande sans effet, et prouver qu'« arrêter » reçu pendant ces pauses donne `paused_user`.
3. **Jobs verts qui n'ont rien fait.** Nouvelle issue `refusee`, code de sortie non nul, message simple, après la sauvegarde de l'état : pour une commande refusée ou « pas encore disponible », et pour « arrêter » sans livre trouvé. Restent verts : une demande déjà traitée, et « arrêter » un livre déjà arrêté ou terminé. Une demande refusée qui a quand même continué l'écriture garde l'issue de cette écriture, avec le refus dans le message.
4. **Relance partielle.** Le contrôle `passageAutorise` est refait au début de `ecrire` et avant le relais, avec l'acteur et le numéro de tentative de l'exécution EN COURS, jamais avec une sortie de `preparer`.
5. **Test de bout en bout manquant.** Sur la vraie base : vraie garde, vrai `driveRun`, passerelle factice ; `echeance` puis `commande_en_attente` donnent `paused_quota`, et le passage suivant reprend et termine sans refaire une étape finie. Ajouter à `exigences` de `gate.yml` si c'est un nouveau fichier.
6. **Mineurs à faire aussi** : le journal ne sort qu'un code, jamais `pausedReason` ; `poserRaison` écrit aussi le code des arrêts durs ; `GH_TOKEN` retiré de l'étape « Arrêter » ; `DEBUT_MS` absent ou illisible = erreur dans GitHub, sans repli muet ; un test pour `lireEvenement` et un pour le branchement `avantForfait` ; le test du rejet non géré doit rougir sans le correctif ; commentaires périmés et écart (a) de D-184 corrigés.

**Accepté tel quel, à écrire dans D-184** : une demande en double pendant une pause `echeance` peut ouvrir une seconde suite de passages, en série, donc sans double paiement ; le plafond d'argent reste la vraie limite.

## PR 51

Branche `claude/tache-4a-4b-chaine`, tâche 4a.4-B (D-187). Deux relectures Sonnet et une Opus sur `62c6dde3` : les dix étapes sont faites, l'ancienne chaîne est intacte, mais le bloc de clarté contredit des gabarits existants. Non fusionnable en l'état.

**Arbitrage du pilote.** Un test rouge avant chaque point de code. Aucun gabarit modifié. Le test d'or et son instantané ne changent pas.

Fichiers autorisés en plus de la consigne : `apps/worker/src/clarte/fiche.ts` et ses tests.

1. **BLOQUANT, renvois entre chapitres.** Le bloc exige « prépare le suivant » et « donne envie de lire la suite » même quand `ctx.mold.structure.allowsCrossChapterTension` est faux (cinq moules, dont `guide`), où les gabarits l'interdisent.
   - Moule sans tension : A4 demande « rien » pour `reprend` et `prepare` ; E2 et E3 disent « la question se résout avant la fin du chapitre, aucun renvoi à un autre chapitre ». `controlerFiches` accepte alors « rien » partout.
   - Moule avec tension : règles actuelles, sauf au dernier chapitre, où E3 conclut le livre au lieu d'annoncer une suite.
   - Un test par cas : sans tension, avec tension, dernier chapitre.
2. **BLOQUANT, E2 et E3 reçoivent le même bloc.** Sépare les règles.
   - E2 (ouverture) : nomme le sujet, reste concret, finit sur la question du lecteur, ne donne pas la réponse. La réponse de la fiche ne lui est montrée qu'avec « pour ta gouverne, ne la donne pas encore ».
   - E3 (chapitre) : après l'ouverture recopiée, répond sans faire attendre, puis suit la fiche ; ne réexplique pas un mot déjà expliqué dans l'ouverture.
   - La phrase de priorité est bornée : le bloc ne l'emporte jamais sur les interdits, les faits et les sources, les balises, le format JSON, la longueur, l'ouverture recopiée et la règle de renvoi entre chapitres.
3. **Histoires réservées, une seule source.** En `clarte-1`, `histoiresDuChapitre` sert le texte de toutes les histoires de `clarte.histoiresReservees`, pas seulement celles citées dans `openingStory`. Le contrôle d'A4 refuse un identifiant d'histoire présent dans `openingStory` et absent de la fiche du chapitre. Test avec deux histoires réservées, dont une seule en ouverture.
4. **Histoires connues, une seule fonction.** Une fonction unique dans `context.ts` rend les identifiants d'histoires connus du livre ; le contrôle d'A4 l'appelle. La tâche 4a.2-B y ajoutera les récits de l'auteur sans toucher à `execute.ts`. Si R4 n'a aucune histoire lisible, le message le dit clairement.
5. **A5 ne reçoit pas les fiches.** En `clarte-1`, retire `clarte`, `registre` et `elementsTitre` de ce que reçoit A5 (limite 62 000 caractères). Vérifie les autres lecteurs de `{{chapterBriefs}}`. Test de taille à 20 chapitres avec des fiches longues, pour A4, A5, E2 et E3.
6. **Empreinte.** Le texte des règles est provisoire ; le retoucher ne doit pas faire repayer un livre en cours. L'empreinte contient une constante `VERSION_CLARTE` et la fiche du chapitre, pas le texte des règles. Un commentaire dit quand changer la version. Tests : même empreinte si seules les règles changent ; empreinte différente si la fiche ou la version change.
7. **Brief illisible.** En `clarte-1`, un `launchBrief` présent mais invalide arrête le livre avec `CONFIG_INVALID` et un message clair, jamais un repli silencieux.
8. **Chaîne changée en cours de route.** Les options sont relues dans le livre à chaque étape, alors que le plan est figé. Si le plan figé et l'option se contredisent (E8 ou E10 au plan avec `clarte-1`, ou l'inverse), le plan figé l'emporte. Test des deux sens.
9. **La fiche est une matière, pas une consigne.** Elle est délimitée et présentée comme telle, hors de la phrase de priorité, et les `{{ }}` y sont neutralisés comme dans `remarques.ts`.
10. **Preuves manquantes.** Un test passe par `executeStep` sans l'option et compare demande et empreinte à des valeurs figées. Un test passe par `appliquerPasse` en `clarte-1` et trouve le bloc dans la demande.
11. **Mineurs.** `controlerFiches` numérote par `position`, pas par rang. Les passes sur une pièce sans chapitre ne citent aucune fiche. « N'invente aucune histoire » précise qu'une scène imaginée et annoncée comme telle reste permise. `geste` n'est demandé que si `actionPolicy` admet les actions. Corrige l'en-tête du test d'or, qui annonce un passage par `optionsFromBook`.

Accepté : l'ordre gabarit, bloc, rappel d'échec, remarques de l'auteur (D-187 b) ; `nombreHistoires` et `nombreTitre` laissés à 4a.3-B et 4a.1-B.

Complète D-187 avec ces choix.

## PR 53

**Arbitrage du pilote.** Module `choix-corrections.ts`, branche `claude/tache-5-3a-choix-corrections`.

1. IMPORTANT. Avec `bloquantsSeulement`, l'éligibilité regarde la gravité MAXIMALE du groupe (hôte et `aussi`), pas celle de l'hôte seul. Cas à prouver : un `important` de `X-exactitude` absorbe un `majeur` de `V-voix` sur le même passage ; le groupe doit être retenu au second tour.
2. Deux reproches ne fusionnent que si leurs passages se recouvrent au même endroit du texte (positions dans le texte normalisé), jamais parce qu'une courte citation se retrouve ailleurs. Si une citation existe plusieurs fois, comparer toutes ses positions.
3. Tests à ajouter : `bloquantsSeulement` avec `maximum` ; une citation courte présente à deux endroits ; une citation C qui contient A et B disjoints (résultat déterministe, aucun reproche perdu).

## PR 54

**Arbitrage du pilote.** Module `citations-sources.ts`, branche `claude/tache-5-5a2-citations`.

1. IMPORTANT. Le test de performance ne construit jamais les fenêtres (paragraphes de 24 mots). Le refaire avec 50 000 mots de texte libre en longs paragraphes et 100 sources de 60 mots, sous 5 s. Le code doit passer largement : indexer les fenêtres une seule fois (par exemple celles des sources dans une `Map`, puis un seul parcours du texte), jamais une construction par source.
2. Une même copie n'est signalée qu'une fois : un passage inclus dans une copie plus longue au même endroit du texte n'est pas signalé en plus. Deux copies à deux endroits différents du texte restent deux constats (il faut corriger les deux).
3. `seuilCopieMots` non entier, inférieur à 1, `NaN` ou infini : `RangeError` en français, jamais une détection éteinte en silence.

## PR 55

**Arbitrage du pilote.** Module `fiche-amazon.ts`, branche `claude/tache-6-6a-fiche-amazon`.

1. IMPORTANT. Un nom d'inspiration passe s'il est coupé par du HTML : `Alba <b>Voisin</b>`, `Alba&nbsp;Voisin`, `Alba<br>Voisin`. Contrôler AUSSI une version sans balises, entités décodées (nommées courantes, décimales, hexadécimales), avec les balises de bloc et `<br>` remplacées par une espace et les balises en ligne retirées sans espace (`Al<b>ba</b> Voisin` doit être vu). Un test par cas.
2. IMPORTANT. Refuser tout `<` suivi d'une lettre, de `/`, `!` ou `?` qui ne forme pas EXACTEMENT une balise permise sans attribut : `<script src=x` non fermé, `<o:p>`, `<my_tag>`, `<!DOCTYPE html>`, `<![CDATA[x]]>`, `<p onclick="x()">`. Garder `<br/>` et `<br />`. Un « < » suivi d'une espace ou d'un chiffre reste du texte.
3. Titre, sous-titre, auteur, mots-clés, catégories : aucune balise, même permise ailleurs.
4. Champs d'une ligne : refuser aussi U+0085, U+2028, U+2029 ; un champ fait seulement de signes invisibles (U+200B, U+FEFF…) est vide.
5. Doublons : comparer après réduction des espaces multiples et insécables.
6. Longueurs : avertissement (pas d'erreur) si la description dépasse 4 000 signes ou un mot-clé 50 signes, avec la mention « limite à confirmer chez Amazon ».

À reprendre dans la partie B (6.6-B) : liste d'inspirations illisible = `undefined`, jamais `[]` ; plancher de prix réel par marché pour le taux de 70 % (2,69 sur amazon.fr) au lieu de 1,77 partout ; dire si le prix est TTC.

## Complément à la tâche 3.2-b (restes de la PR 48)

**Arbitrage du pilote.** La relecture de la PR 48 est favorable. Ces restes se traitent dans 3.2-b (D-194), en plus de la section 3.2-b de `CONSIGNES-VAGUE-5.md`.

1. Pause à la limite d'étape : si aucun relais ne part (pas de progrès, 6e passage, relais en échec), la raison enregistrée le dit et demande « Reprendre » ; elle ne dit jamais « le livre reprend seul ».
2. Arrêt forcé à 5 h 35 sans relais possible : le run passe en pause avec sa raison, il ne reste pas `running` sans passage vivant.
3. Livre terminé avant le relais : succès et sauvegarde finale, jamais « le livre n'avance plus ».
4. Relancer un job dont la demande a été refusée redonne le même refus avec un code de sortie non nul, maintenant que la base est conservée.
5. Tests manquants : code de sortie 1 pour une issue `refusee` ; résultat de `controlerExecution` réellement pris en compte ; une coupure par `stopBefore` sur vraie base.
6. `choisirCommit` : l'ordre « sauvegarder, puis marquer en pause, puis relayer » est vérifié par un test ; une sauvegarde ratée empêche le relais.

## PR 56

### Second passage (20/12/2026) : SEULS ces points restent à faire, les dix points plus bas sont acquis

**Arbitrage du pilote.** Principe : dans le doute, le module refuse et signale. Une correction refusée se voit, une date fausse dans le livre ne se voit pas. Tête de départ : `77c24ecc`. Un test rouge avant chaque correction.

1. **Date inventée (bloquant).** Faits : « Ouverte le 4 mars 2021 ». Aujourd'hui « Ouverte en juin » devient « Ouverte en avril » ; « 4 juin 2020 » avec un passage réduit à « 2020 » devient « 4 juin 2021 » ; « 4 juin 2019 » avec un passage « 4 juin » devient « 4 mars 2019 ». À faire :
   - lire les dates sur la LIGNE APRÈS remplacement, pas seulement dans la proposition ; toute date qui touche la zone remplacée est contrôlée en entier : chacun de ses éléments écrits (jour, mois, année) doit venir d'UNE MÊME date des faits ;
   - un mois seul, abrégé (« avr. », « Apr. ») ou avec l'année seule compte comme une date partielle et suit la même règle ; « may » et « mars » ne comptent que s'ils sont à côté d'un nombre ou après « en », « in », « de », « of », « le » ;
   - les nombres d'une date des faits ne servent pas de preuve pour un nombre qui n'est pas une date (« 4 salariés » n'est pas prouvé par « 4 mars ») ;
   - langue du livre autre que le français ou l'anglais : toute proposition où un nombre de jour ou une année est à côté d'un mot en lettres qui ne figure pas dans le passage d'origine est refusée ; limite écrite en tête du module.
2. **Atténuation refusée à tort (bloquant).** « La tour mesure 273 mètres, un record mondial. » vers « La tour mesure 273 mètres » doit être posée. La garde « déjà en place » ne vaut que si `after.length > before.length`.
3. **Guillemet orphelin (bloquant).** Refuser (`phrase-incomplete`) toute suppression dont les guillemets (« », “ ”, ") ou les parenthèses ne sont pas équilibrés dans le passage supprimé. Deux tests : ouvrant seul et fermant seul.
4. **Nom propre en début de phrase.** Les mots de `COURANTS` sont admis en début de phrase ; compléter avec les élisions (c, s, j, m, t, qu, d, l, n). « Zarbi » reste refusé dans les trois positions.
5. **Incise après suppression.** Refuser si la suite commence par un tiret, ou si la citation supprimée finit par « ! » ou « ? » hors français.
6. **Ponctuation finale.** Ni double ni perdue : « 237 mètres. » » suivi d'un point, « J.-C. », et proposition qui finit par » sans point. En cas de doute, refuser.
7. **Mots composés et intervalles.** Le trait d'union compte comme une lettre ou un chiffre aux bords : « Dupont » n'est pas trouvé dans « Dupont-Martin », ni « 1939 » dans « 1939-1945 ».
8. **Bords du passage.** Les espaces au début et à la fin du passage cité sont ignorés. Une date de fait au format `2021-03-04T00:00:00Z` est lue.
9. **Corrections voisines.** Deux corrections dont les zones élargies se touchent : la seconde n'est PAS posée et reste signalée, au lieu d'être posée avec un état `echoue`. Écris cette règle en tête du module.
10. **Tests manquants.** Date en chiffres ambiguë refusée (`03/04/2021`) ; nombre prolongé à droite (« 1 » dans « 1 200 »). Chacun doit rougir quand on retire sa règle.
11. **D-190** : remettre la numérotation du complément en ordre.

Fin : `origin/lot-1-clarte` fusionnée dans la branche, contrôle complet vert, plus aucun envoi ensuite.

### Premier passage (fait)

**Arbitrage du pilote.** Module `corrections-faits.ts`, branche `claude/tache-5-5a1-corrections-faits`. Principe : au moindre doute, ne pas corriger et le dire dans `nonCorriges`. Chaque cas cité devient un test, joué de bout en bout (`preparerCorrections`, `appliquerEditions`, `verifierCorrections`).

1. BLOQUANT. Proposition identique au passage, ou différente seulement par la typographie : le constat va dans `nonCorriges` avec son motif. `verifierCorrections` ne rend jamais `reussi` pour une édition sans effet.
2. BLOQUANT. Nom propre inventé. Le début de phrase se juge à la place réelle dans le livre, pas dans la proposition seule ; un point d'abréviation (« M. », « Dr. ») ne commence pas une phrase. Pour un constat `nom-propre`, tous les mots à majuscule sont contrôlés, le premier compris. Pour les autres constats, un premier mot de phrase à majuscule absent du passage d'origine et du fait est refusé, sauf mot courant d'une courte liste (articles, pronoms, prépositions…). Cas : « Dupont » → « Zarbi » ; « M. Zarbi » ; « Zarbi a fondé cette école. » ; « Paris » → « Lyon ».
3. IMPORTANT. Une date se compare entière. Jour, mois et année de la proposition doivent venir de la MÊME date du fait ; mois en lettres compris ; `03/04/2021` se lit en jour/mois si le livre est en français, et une date en chiffres ambiguë dans une autre langue est refusée. « 03 » et « 3 » sont égaux.
4. IMPORTANT. Suppression refusée si la suite du paragraphe commence par une minuscule (guillemet ouvrant éventuel ignoré). Couvrir « … », « ! », « ? » et le cas anglais `"…!" she said.`.
5. IMPORTANT. Guillemet fermant français : reconnaître une espace ordinaire, insécable ou fine avant « » ».
6. IMPORTANT. Aucun remplacement si un chiffre ou une lettre touche le passage, ni si un nombre plus long l'englobe (« 200 euros » dans « 1 200 euros », « 5 salariés » dans « 15 salariés »). Une telle occurrence ne compte pas non plus dans la recherche d'unicité.
7. Ponctuation finale : la proposition garde celle du passage remplacé ; jamais « .. » ni point perdu.
8. Début de pièce : `lastIndexOf` à -1 donne la position 0.
9. Double application : avant d'appliquer, une pièce qui contient déjà le nouveau texte à cet endroit n'est pas modifiée ; rejouer le même plan ne change rien (« 5 chats » → « 5 chats noirs »).
10. Tests manquants, à prouver en retirant la règle puis en la remettant : balises `{{…}}`, `date` du fait, `!ancienPresent`, tri de `positionsARelire`, abréviation, minuscule initiale, plusieurs phrases, saut de ligne proposé, unicité du `before`. Le test « occurrence unique même si `location` dit autre chose » doit avoir une vraie attente. Le rapport du test de départ passe par `factCheckReportSchema.parse`.

Limites à écrire en tête du module : espace entre deux nombres lue comme un seul nombre ; variantes typographiques ailleurs dans le livre non signalées.

## PR 56, troisième passage

Deux passages ont bouché des cas un par un, et chaque relecture en a trouvé d'autres. **Arbitrage du pilote : on change de méthode.** Au lieu de lister ce qui est interdit, le module n'accepte une date que si elle est ENTIÈREMENT celle d'un fait ; tout le reste est refusé et signalé. Cette section l'emporte sur les deux précédentes pour les dates et les nombres. Les exemples ci-dessous sont les tests rouges à écrire d'abord.

1. **Une seule règle pour les dates.** Fabriquer une fonction pure `datesDe(texte, langue)` qui rend les expressions de date entières (jour, mois, année, chaque partie pouvant manquer). Comparer les dates de la ligne AVANT et APRÈS le remplacement. Si elles diffèrent, chaque date nouvelle doit être celle d'UN fait de la correction, lue d'un seul bloc : jour + mois + année, mois + année, ou année seule, identique au fait ou plus courte que lui. Un mois seul, un jour seul, un jour + mois sans année, ou une date mêlant deux faits : refusé.
2. **« mars », « mai » et « sept ».** En français, « mars » et « mai » en minuscules sont TOUJOURS un mois, quel que soit le mot d'avant (« depuis mars », « début mars », « de janvier à mars » : refusés). « Mars » avec majuscule n'est un mois que voisin d'un nombre de date (jour avant, année après) ; « Le rayon de Mars vaut 3 000 km » → « 3 390 km » doit passer. « sept » sans point n'est un mois que suivi d'une année ; « sept amis » n'en est pas un. En anglais, « march » et « may » en minuscules ne sont pas des mois ; « March » et « May » en sont un.
3. **Autres langues que le français et l'anglais.** Refuser tout constat de type `date`, et toute correction dont le passage, la proposition, ou les mots voisins de la zone remplacée contiennent un nom de mois de cette langue (petite table pour de, es, it, nl, pt, nb), ou dans laquelle une année (quatre chiffres sans séparateur, de 1000 à 2100) apparaît ou disparaît. Langue inconnue de la table : même refus pour les années, et tout mot nouveau voisin d'un nombre est refusé. « 5 Katzen » → « 6 Katzen » et « 12 pisos » → « 15 pisos » restent acceptés.
4. **Une année n'est pas une quantité.** Un nombre qui ne vient que de la date d'un fait ne prouve qu'une date : « 300 salariés » → « 2021 salariés » avec le fait « Ouverte le 4 mars 2021 » est refusé. Il n'est accepté que si le nombre qu'il remplace est lui-même une année de date. Même chose pour le jour.
5. **Nombres comparés entiers, selon la langue.** Lire « 1,200,000 » d'un seul bloc en anglais ; « 1,200 residents » ne correspond pas à « 1,200,000 », et « 1.200 » n'est pas « 1,200 ». Ajouter U+2009 aux espaces admises entre milliers.
6. **Un mot déjà présent dans le passage n'est jamais « nouveau »**, constats `nom-propre` compris, comparé sans tenir compte de la majuscule : « Cette école fut fondée par Dupont. » → « Cette école fut fondée par Durand. » doit passer. « Zarbi » reste refusé partout.
7. **Signe et unité.** Un « - » ou un « % » ajouté ou retiré contre un nombre remplacé doit figurer ainsi dans le fait ; sinon refus.
8. **Petits défauts.** Pas de point ajouté ou gardé au milieu d'une phrase (« en 52 av. J.-C. et laisse » → aucun « . et ») ; guillemets et parenthèses équilibrés aussi après un remplacement ; texte mis en forme NFC avant de chercher les mois.
9. **Tests de garde manquants** : « Martin » dans « Dupont-Martin », et corrections voisines exactement sur la borne.
10. Les cas de refus de trop NON cités ici restent refusés et signalés : c'est voulu. Ne pas ajouter d'autre exception. Les saisons et les jours en lettres : refusés s'ils sont nouveaux dans la proposition.
11. Supprimer les règles des passages précédents devenues inutiles, au lieu de les empiler ; réécrire D-190 en une seule version à jour. Garder tous les tests existants ; si l'un contredit cette section, le dire dans le compte rendu avant de le changer.

## PR 62

Relecture Sonnet : la recette entre bien dans l'empreinte, l'ancienne chaîne est intacte, aucun nom d'inspiration ne passe. Contrôle complet 50569120478 vert. Reste ceci.

**Arbitrage du pilote.**

1. `execute.ts` : l'écart (+11 lignes, D-195 point 7) est ACCEPTÉ, car `histoiresParChapitre` ne se branche pas sans lui. N'y toucher à rien d'autre.
2. **Deux fins contraires dans E3.** La règle demande une dernière phrase qui donne envie de lire la suite, la recette demande de finir par une leçon, une chute ou une action. Écrire l'ordre dans la règle d'E3, chapitre non final : le champ « Fin » de la recette règle la conclusion du chapitre ; APRÈS elle vient une seule phrase, la toute dernière, qui ouvre sur le chapitre suivant. Dernier chapitre : la fin de la recette est la dernière chose lue, aucune phrase d'ouverture.
3. **Place du principe contre règle d'E2.** Écrire dans E2 que le champ « Place du principe » concerne le chapitre, pas l'ouverture : l'ouverture pose la question et ne donne pas la réponse, quel que soit le style.
4. **Phrase ambiguë d'E2** (« remplace la règle d'ouverture par une scène concrète ») : la réécrire pour qu'elle n'ait qu'un sens.
5. **E3 ne reçoit pas le champ « Ouverture »** : l'ouverture est déjà écrite et recopiée.
6. **Tests.** Assembler le texte complet d'E2 et d'E3 (chapitre du milieu et dernier) pour CHAQUE style de la liste unique, et vérifier les points 2 à 5. Le test d'intégration sur les noms d'inspiration tourne pour deux styles. Remplacer le test « règle reformulée = même empreinte » par un test qui change vraiment le texte d'une règle.
7. `VERSION_CLARTE`, les gabarits et l'ancienne chaîne ne bougent pas.

## PR 61

Trois relectures (une Opus, deux Sonnet) : NON. L'ancien chemin est intact et le retrait tient en une transaction. La reprise, le retrait du texte et le plan sont à corriger. Chaque point commence par un test rouge ; les points 1, 2, 3 et 7 demandent un test d'intégration sur base réelle.

**Arbitrage du pilote.**

1. **Reprise du juge** (`visuals.ts` l.693-746, l.861). Un verdict `passed` déjà en base pour la même cible rend « approuvé » sans appel, même au 3e essai. Le verdict et `asset.approved` s'écrivent dans une seule transaction. Une coupure entre un refus et la régénération reprend à la régénération, sans rejuger la même image ni compter un refus de plus. Une régénération déjà payée est relue, pas repayée (clé distincte par essai).
2. **Une figure écartée ne revient pas.** `chapterVisuals` (`context.ts` l.679, autorisé pour cela) ne propose plus les figures écartées en `clarte-1`. La branche « déjà écarté » de `visuals.ts` l.532 rappelle `retirerSchemaDuLivre`, qui est sans effet si la balise est absente. Couvrir `update-chapter` et `new-edition-full`. Si A5 reprend la clé pour un schéma réellement nouveau (autre message), il repart comme neuf. Le Studio (`donnees-mises-a-jour.ts` l.97) ne propose plus les schémas écartés à rafraîchir.
3. **Dessin impossible trois fois : le schéma est retiré, le livre continue**, comme pour trois refus du juge, et le retrait est signalé. Une panne (réseau, quota, plafond, réponse absente) n'est PAS un dessin impossible : elle suit la reprise normale et ne retire jamais rien.
4. **Retrait du texte : prudent.** Ne supprimer une phrase entière que si elle ne fait que renvoyer au schéma : liste fermée de tournures (« voir / regarde / observe le schéma… », « le schéma (ci-dessous, ci-dessus, suivant)… montre / résume / illustre… ») et déterminant + nom du dessin en sujet ou complément direct. Jamais sur le seul mot « figure » ou « dessin ». Le découpage en phrases ne coupe pas « 1.5 » ni une abréviation. Balise au milieu d'une phrase : ôter la balise seule, garder la phrase, signaler. Les quatre phrases du rapport (« Le courage figure parmi les vertus utiles. », « Elle avait le dessin dans la peau depuis l'enfance. », « Avec 1.5 heure par jour, le schéma devient une habitude. », « Comme le montre le schéma {{fig:f}} chaque étape compte. ») sont des tests.
5. **Doute signalé.** Chercher le renvoi avant ET après la balise. Plusieurs phrases candidates ou aucune : garder le texte et rendre `renvoiIntrouvable` vrai ; TOUS les appelants, dont `visuals.ts` l.536 et l.550, l'écrivent au journal du livre avec le chapitre et le schéma.
6. **`update-visuals` ne relance pas tout le livre.** L'arête `I5 → ASSEMBLAGE` est une arête d'ORDRE, pas de donnée. Le plan d'une mise à jour de schémas contient seulement le rendu, I5, CONTROLE-SCHEMAS, la traduction des étiquettes si elle existe déjà, et la fabrication : ni W4, W5, W6, ni jury, ni correction globale. Test : la liste exacte des étapes, pour une figure sur trois chapitres, dans les deux chaînes.
7. **Autres langues.** En `clarte-1`, `T1:<langue>` dépend aussi de CONTROLE-SCHEMAS. Le retrait ôte la balise et la légende dans toutes les langues déjà écrites du livre ; la phrase de renvoi n'est cherchée qu'en français, ailleurs elle est signalée.
8. **Piège `chiffre-schema`** : `packages/cli/calibration/piege-chiffre-schema.json`, le code de calibration qui le charge et `calibrate.pieges.test.ts` sont AUTORISÉS. Le brancher, sans aucun appel payant.
9. **Solidité.** `figKey` validée par une expression stricte (lettres, chiffres, `_`, `-`, 64 au plus) avant toute écriture de fichier, sans casser les clés existantes. Les fichiers d'un nouveau dessin sont écrits sous un nom temporaire, puis renommés, APRÈS avoir remis `approved` à faux.
10. **Tests faibles** : poche, vérifier la taille minimale des textes imprimés ; ancienne chaîne, prouver que Mermaid est bien pris ; « Mermaid refusé » avec un vrai format Mermaid ; `replierSurGabarit` jamais appelé en `clarte-1` ; l'ordre I5 avant ASSEMBLAGE vérifie d'abord que les deux existent ; « fabriqué sans l'image » fabrique vraiment ou change de titre.
11. `packages/shared/src/pipeline/plan-partiel.ts` est autorisé pour le point 6. `tribunal.ts` et `clarte/consignes.ts` restent interdits. `execute.ts` est aussi modifié par la PR 62 dans `controlerFichesA4` : ne pas toucher cette fonction. Mettre D-197 à jour en une seule version.

## PR 63

Audit Opus : NON. Deux défauts d'argent prouvés par simulation, dix mineurs. Sans défaut : rotation, restauration, enveloppe, secrets, injection, relais. Chaque point commence par un test rouge.

**Arbitrage du pilote.**

1. **BLOQUANT. Chaque sauvegarde porte sa marque d'ouverture.** Aujourd'hui `ouvrir()` pose une seule marque, sur l'archive de départ (`scripts/lib/ecrire-livre/sauvegarde-livre.ts:204`) ; les sauvegardes périodiques et celles de l'enveloppe (l.106-126) n'en posent pas, et `ouverturesAProvisionner` (`ouvertures.ts:22-26`) écarte une marque plus ancienne que l'archive restaurée. Après une coupure, jusqu'à 6 $ dépensés sont oubliés. Correctif : après CHAQUE dépôt vérifié et avant `noterSauvegarde`, poser une marque sur la nouvelle archive. Marque impossible = sauvegarde en échec. Les anciennes marques restent ouvertes ; la fin propre les ferme toutes. Une même coupure ne compte qu'UNE provision, pas une par marque. `sauvegardeur.test.ts:201` fige le défaut : le réécrire, et corriger la phrase de `CONSIGNES-VAGUE-5.md` § 3.2-b qui le demandait (dire l'écart dans D-194).
2. **BLOQUANT. La reprise transmet la bonne archive.** `reprendre` dépose S2 mais le script transmet S1 (`scripts/ecrire-livre.ts:234` ; `sauvegarde-livre.ts:178-202`). Transmettre `sauvegarde.derniere`. Test en deux processus, par `REPRISE` et `lireReprise` : deux coupures de suite, la provision est comptée à chacune.
3. **Refus conservé** (`ecrire-livre.ts:180-201, 223`) : un refus après ouverture est gardé dans l'archive ou dans l'état publié, pour ne pas être rejoué. Corriger D-194, qui affirme trop.
4. **Rejet de `piloter`** (l.273) : pause propre, puis sauvegarde de fin, puis sortie en erreur.
5. **Délais** : `gh`, `docker` et `tar` (`executeur.ts`) ont une durée maximale ; dépassée = échec net avec un message clair.
6. **Deux échecs, pas un.** Une sauvegarde de garde ratée est retentée une fois ; le passage s'arrête au deuxième échec de suite.
7. **Réserve unique de plus de 6 $** : sauvegarder APRÈS cette réserve et AVANT l'appel, pour que l'archive la connaisse. Si ce n'est pas faisable sans toucher `packages/llm`, provisionner la plus grande réserve possible du livre, et le dire dans D-194.
8. **Archive ancienne non effacée** (`depot-sauvegardes.ts:260-265`) : avertissement, jamais un échec de la sauvegarde qui vient de réussir.
9. **Message « livre tout neuf »** (l.228) : `dejaCommence` se lit dans la base ou les archives, pas dans le numéro de passage.
10. **Tests** : au moins un test coupe APRÈS une sauvegarde périodique, un autre après une sauvegarde de l'enveloppe, et compare dépense réelle et dépense connue.
11. À écrire dans D-194 pour la tâche 3.3-b : la raison de la pause n'est pas dans l'archive, ne pas l'y lire ; les gabarits ne sont pas extraits au commit de départ ; la dépense incertaine n'est pas encore affichée.

## PR 64

Quatre relectures : une OUI, trois NON. Migration, sauvegardes et ancienne chaîne sont saines. Les défauts ne touchent que `clarte-1`. Chaque point commence par un test rouge, avec le même scénario en ancienne chaîne comme témoin.

**Arbitrage du pilote.**

1. **BLOQUANT. L'accord de Will débloque vraiment le chapitre.** Après trois refus et la restauration d'une meilleure version, `humanOverride` est posé sur des verdicts d'un autre texte, que `verdictCompte` écarte : le livre reste en `paused_user` pour toujours (`tribunal.ts:376-386, 499-521, 638, 1131-1160, 1285-1310`). Correctif : au moment de l'accord, écrire l'empreinte du texte RÉELLEMENT présenté, et faire compter cet accord à la reprise pour ce texte. Si le texte change après l'accord, l'accord ne vaut plus et le chapitre est rejugé. Ne jamais traiter « aucun refus » comme « accepté ». `scripts/arbitrer-chapitre.ts:72-86` fait pareil, par la même fonction. Cas à tester : accord après restauration, accord sans restauration, texte retouché avant puis après l'accord.
2. **BLOQUANT. L'empreinte est celle du texte en base.** `appliquerPasse` rend le texte brut alors que `upsertPiece` enregistre `normaliserTypographie(contenu)` : une simple apostrophe droite périme tous les verdicts, la reprise repaie des juges et une boucle est perdue. En `clarte-1`, l'empreinte se calcule sur le contenu réellement enregistré. L'ancienne chaîne reste identique à l'octet. Test avec apostrophe droite, points de suspension et deux-points, quota en boucle 2.
3. **Pause entre deux passes.** Quota après W1 : W2 est perdue, car les verdicts de la boucle sont périmés. Garder les passes encore dues de la dernière boucle complète et les rejouer avant de juger.
4. **W3 à l'entrée** (l.328-348) : elle ne repart pas sur un texte qu'elle a déjà traité, ni sur un texte accepté par Will.
5. **`runRejudgeDiff`** (l.1733-1747) ne consomme pas une boucle du chapitre et ne peut pas, seule, provoquer un arbitrage.
6. **`contexteHarmonie`** (`clarte/juges.ts:141`) : filtrer par POSITION, pas par rang. Le chapitre n est en position n + 1. Test avec un chapitre absent.
7. **Rapport qualité** (`packages/tribunal/src/report.ts:82, 102`) : en `clarte-1`, seuils et caractère bloquant des nouveaux juges, lus dans le registre.
8. **Studio** (`apps/studio/src/lib/verdicts.ts:184-192`, `donnees.ts:305, 368, 839`) : un verdict d'un ancien texte n'est pas affiché comme actuel. Verdict sans empreinte = comme avant.
9. **Tests** : `L-lecteur` non bloquant prouvé par le seed ; `readingContract` présent pour L12 et `L-lecteur` ; `contexteDuJugeClarte`, `decideLoopClarte` et `substituerFiction` appelés par `runChapterTribunal` ; au moins une passe W jouée (tous les verdicts valent 9 aujourd'hui) ; l.252, jouer l'accord jusqu'au bout.
10. À écrire dans D-196 : pièces, rejudge, double jury et traduction gardent les douze anciens juges ; `buildJudgePrompt` insère le texte sans délimiteur (ancien, hors périmètre).
11. **Fusion de la base d'abord.** Conflits attendus : `gate.yml` (garder les lignes des deux côtés), `clarte/chaine.integration.test.ts`, `tribunal.ts`, `DECISIONS.md`. Dans le compte rendu, dire comment `tribunal.ts` a été résolu. Aucune deuxième migration.

## PR 56, quatrième passage

**Arbitrage du pilote.** On n'allonge plus aucune liste d'exceptions. On inverse la règle : une correction qui touche au temps n'est acceptée que sous UNE forme exacte ; tout le reste est refusé et signalé. Une correction refusée se voit, une date fausse non. Cette porte passe AVANT tous les autres contrôles, et les anciens contrôles de date devenus inutiles sont retirés (`refusDate`, repérage en vrac, années lues comme quantités).

**La porte, dans une fonction pure à part (`porteDuTemps`, fichier `porte-temps.ts`)**

1. Comparer la ligne avant et la ligne après mot à mot (préfixe et suffixe communs, puis plus longue suite commune). On obtient des blocs remplacés : mots retirés, mots ajoutés.
2. « Mot du temps » = tout mois (toutes langues servies, entier ou abrégé, avec ou sans point, majuscule ou non), tout nombre de 1000 à 2100 écrit en chiffres, toute date en chiffres, tout nombre ordinal ou romain suivi ou non de « siècle », et le lexique : siècle, décennie, année, an, trimestre, semestre, mois, semaine, jour, saison, début, fin, mi-, avant, après, vers, dès, depuis, jusque, veille, lendemain, hier, demain, dernier, prochain, il y a, av., apr., J.-C. et leurs équivalents anglais (century, decade, year, ago, late, early, before, after, since, until, last, next, BC, AD). Les nombres écrits en lettres comptent comme des nombres.
3. Si un bloc contient un mot du temps ou un nombre, avant ou après, et que l'une des deux lignes contient un mot du temps, alors la correction n'est acceptée que si TOUT ceci est vrai :
   - un seul bloc dans la ligne ;
   - élargi à la date entière, le bloc remplace UNE date canonique par UNE date canonique de la MÊME forme, parmi quatre : « jour mois année », « mois année », « en année », et l'ordre anglais « month day, year » ; jour en chiffres (ou « 1er »), année à quatre chiffres ;
   - les deux mots avant et les deux mots après la date sont identiques, et aucun n'est un mot du temps ni un nombre (hors « le », « en », « in », « on ») ;
   - la nouvelle date est ENTIÈREMENT celle d'un fait, et ce fait ne contient qu'une seule date, lisible d'une seule façon. Un fait écrit « 03/04/2021 » ne prouve rien. Un nombre d'un fait ne vaut année que dans une date canonique.
4. Si un bloc ne contient ni nombre ni mot du temps, les dates de la ligne doivent rester identiques et au même rang, et les deux mots de chaque côté de chaque date doivent être inchangés. Sinon, refus.
5. Si aucune des deux lignes ne contient de mot du temps, un nombre ajouté doit se trouver dans un fait, suivi du MÊME mot (« 1950 élèves » prouve « 1950 élèves », jamais « ouvert en 1950 »).
6. Un seul motif de refus nouveau : « date ou durée à vérifier à la main ».

**Tests rouges d'abord, un par exemple, tous refusés.** Fait « ouvert le 4 mars 2021 » : « le trois mars 2021 », « le premier mars 2021 », « la veille du 4 mars 2021 », « fin 2021 », « second semestre 2021 », « avant 2021 », « l'an dernier », « deux mille vingt », « the fifth of March 2021 », « late 2021 », « en juill. 2021 », « en fév. 2021 », « in may 2021 ». « début 2021 » vers « fin 2021 » sans fait. Faits « Mar 4, 2021 » et « Mar 9, 2018 » : « Mar 9, 2021 ». Fait « 3 salles, le 5 mai 2021 » : « le 3 et le 5 mai 2021 », « du 3 au 5 mai 2021 », « 3-5 mai 2021 ». « 12 salles » : « 12/2021 ». « 1950 élèves » : « ouvert en 1950 ». « 1500 élèves » vers « 2021 élèves », avec un fait « En 2021 ». « Ouverte en 1990, fermée en 2001 » inversées. Fait « 03/04/2021 » : « April 3, 2021 » et « March 4, 2021 ». « 17e » vers « 18e siècle », « xviiie siècle », « 1200 av. J.-C. » vers « 1200 », « années 80 » avec « 80 salles », « il y a 4 ans », « en 476 » avec « 476 tours ». « oct. de 2020 » vers « dic. de 2020 » (es), « Okt. » vers « Dez. » (de).

**Acceptés, à prouver aussi** : « le 3 mars 2021 » vers « le 4 mars 2021 » ; « en 2019 » vers « en 2021 » avec un fait « en 2021 » ; « mars 2019 » vers « mars 2021 » avec un fait « mars 2021 » ; « March 3, 2021 » vers « March 4, 2021 » ; « 1500 élèves » vers « 1950 élèves » avec un fait « 1950 élèves », sans date dans la ligne ; un nom propre corrigé loin d'une date inchangée.

**Test général** : engendrer au moins 2 000 lignes à partir de gabarits (date, quantité, lexique du temps, français et anglais) et vérifier que toute correction acceptée qui change une date donne exactement la date d'un fait. Graine fixe, aucune dépendance nouvelle.

**Reste du troisième passage** : ajouter le test de borne du point 9 (`g.debut <= cand.fin`, qui rougit avec `<`). D-190 est réécrite en une seule version. Le module n'est toujours branché nulle part.

## PR 64, deuxième passage

Relecture Opus de `09868f24` : points 2, 4, 5, 6, 7, 10, 11 bons. Trois défauts bloquants rejoués avec des juges simulés, plus trois mineurs. Cause commune : `accordPourLeTexte` conclut dès qu'un accord existe et qu'aucun refus ne porte sur le texte courant.

**Arbitrage du pilote.** Tout ce qui suit vaut pour `clarte-1` seulement ; l'ancienne chaîne reste strictement identique.

1. **Règle fermée : l'état de chaque juge BLOQUANT**, calculé par UNE fonction pure testée :
   - `accepte` : son dernier verdict sur l'empreinte du texte courant a passé ou porte l'accord de Will ; ou, sans verdict sur ce texte, son dernier verdict (toutes empreintes) a passé.
   - `refuse` : son dernier verdict (sur ce texte, sinon toutes empreintes) est un refus sans accord qui vaille pour le texte courant. Un accord donné sur un AUTRE texte ne vaut rien.
   - `jamais_entendu` : aucun verdict.
   - Seul l'accord donné sur un juge bloquant compte ; un accord sur `L-lecteur` ne change rien à la décision.
2. **Quand conclure.** Tant que la dernière boucle permise n'est pas complète (tous les juges bloquants entendus), l'accord ne conclut JAMAIS : le flux normal reprend, les verdicts du même texte et de la même boucle sont repris sans repayer, un verdict accepté par Will y compte comme passé, et seuls les juges manquants sont appelés. Boucles épuisées et complètes : tous `accepte` → convergence avec `arbitrated: true` ; sinon arbitrage redemandé pour les seuls juges `refuse`, sans appel payé.
3. **Jamais d'arbitrage sans bouton.** La liste des verdicts arbitrables vient de la même fonction pour le tribunal, la page qualité du Studio et `scripts/arbitrer-chapitre.ts`. Un accord périmé (texte changé depuis) redevient arbitrable. Chaque juge nommé dans une demande d'arbitrage doit avoir un verdict que l'écran ET le script savent accepter : à prouver par un test. Si le Studio ne peut pas importer la fonction du worker, la mettre dans un module pur de `packages/shared` (import relatif, jamais la racine côté navigateur).
4. **M1** : en `clarte-1`, la W3 de fin de boucle a une clé distincte de la W3 d'entrée ; une coupure sur elle la fait rejouer avant de rejuger.
5. **M2** : réglé par le point 3 (version restaurée d'une boucle antérieure : même réponse à l'écran et dans le script).
6. **M3** : réglé par le point 2 (texte réécrit après l'accord : il est rejugé).
7. **`readingContract`** : l'écart est ACCEPTÉ. L12 et `L-lecteur` lisent le texte seul, comme un vrai lecteur. Retirer « à confirmer » de D-196.
8. **`runRejudgeDiff`** : vérifier s'il pose `paused_user` en cours de passage ; si oui et si `clarte-1` peut y arriver, même correction qu'au point 5 du premier passage ; sinon l'écrire dans D-196.

**Tests rouges d'abord**, sur `runChapterTribunal` avec juges et base simulés :
- B1 : boucle 1, L12 passe, H refuse, quota sur X ; OUI sur H ; reprise → X, V appelés, pas de convergence avant.
- B2 : boucles épuisées, H et V refusent, texte retouché ; OUI sur V seul → H redemandé. Même cas avec un OUI sur `L-lecteur` seul → H et V redemandés.
- B3 : OUI sur H, puis texte changé → arbitrage redemandé, ET un verdict arbitrable existe pour l'écran et pour le script ; le second OUI fait converger.
- M1, M2, M3, un test chacun.
- Un test général : toutes les combinaisons d'états de trois juges (passé, refusé, accepté sur ce texte, accepté sur un autre texte, jamais entendu) et de boucle (en cours, épuisée) ; invariants : jamais de convergence avec un juge bloquant refusé ou jamais entendu ; jamais d'arbitrage sans verdict arbitrable.

## PR 56, cinquième passage

Relecture Opus de `ae2a0982` : les 51 anciens contre-exemples sont refusés, les corrections banales passent. Trois trous restent, rejoués.

**Arbitrage du pilote.** On ne rallonge pas les listes : on ferme. Un refus de trop est accepté, une date fausse non.

1. **Le fait subit la même rigueur que le livre** (`datesDuFait`, `preuveDeDate`). Un fait ne prouve une date que si, cette date ôtée, il ne contient AUCUN mot du temps, AUCUN autre nombre de 1000 à 2100, et si `voisinFautif` appliqué au fait rend null. À refuser : « s'est tenu du 3 au 5 mai 2021 » ; « from May 3 to May 5, 2021 » ; « avant mars 2021 » ; « fin mars 2021 » ; « la veille du 4 mars 2021 » ; « après le 4 mars 2021 » ; « Fermé en 1990, le musée avait ouvert vers 1985 » ; « en 1250 av. J.-C. » ; « 1250 BC ».
2. **Un nombre de 1000 à 2100 sans séparateur de milliers est TOUJOURS une année**, jamais une quantité, quel que soit le mot qui suit. Le changer hors d'une date canonique prouvée = refus. À refuser : « de 1914 à 1917 » → 1919 ; « from 1914 to 1917 » ; « entre 1850 et 1860, » ; « La Constitution de 1958 » → 1962 ; « tiré en 1500 exemplaires » → 2000. Pour les autres quantités, le mot qui suit doit être non vide, ni ponctuation, et identique dans le fait : mot vide = jamais une preuve.
3. **Tout mot du temps gèle son voisinage** : la règle 4 s'applique aux deux mots de chaque côté de tout mot du temps reconnu, pas seulement des dates canoniques. À refuser : « Dix ans plus tard » → « plus tôt » ; « Two years later » → « earlier » ; « une dizaine d'années » → « une vingtaine d'années » ; « une dizaine de jours » → « une quinzaine de jours ».
4. **Lexique** : ajouter « yesterday » et « tomorrow », plus, une seule fois et sans chercher l'exhaustivité : matin, soir, midi, minuit, morning, evening, noon, midnight, récemment, jadis, recently ; heure(s), minute(s), seconde(s), hour(s), minute(s), second(s) comme unités de durée.
5. **Tests trompeurs** : `porte-temps.test.ts` (« deux dates dans un fait ») et `corrections-faits.test.ts` (« Mar 9, 2021 mêle deux faits ») sont refusés pour « plus d'un bloc ». Ne changer qu'un morceau (« 3 mars 2021 » → « 4 mars 2021 » ; « Mar 4, 2021 » → « Mar 9, 2021 ») et vérifier le DÉTAIL du refus.
6. **Test général** : ajouter des gabarits de faits avec plage, qualificatif, année en « de AAAA », seconde année, et des phrases « plus tard / plus tôt ». Il doit rougir si on retire le point 1, 2 ou 3.
7. **D-190** : écrire les limites restantes, sans les corriger : Moyen Âge/Renaissance, fêtes, nineties, mensuel/annuel, « centaine » → « dizaine », « moitié » → « quart », « mètres » → « kilomètres » quand seule l'unité est citée, champ `date` d'un fait dont la phrase ne parle pas de l'événement. Pour 5.5-B : `factId` obligatoire dès qu'une correction touche un nombre.

Les corrections banales déjà acceptées par les tests le restent, sauf celles que les points 1 à 4 refusent expressément : les lister dans le compte rendu.

## PR 61, deuxième passage

Relecture Opus de `976afca8` : points 1, 2, 5, 6, 7, 8, 10, 11 bons. Restent les points 3, 4 et 9.

**Arbitrage du pilote.**

0. **D'abord** : fusionner `origin/lot-1-clarte` ; conflit attendu dans `execute.ts`, bloc `glossary` de `buildContext` : garder le `orderBy` de la PR 65, aussi dans `fabrication.ts`.
1. **Une panne n'est pas un dessin impossible** (`execute.ts:1372`). Compter les seuls dessins refusés de l'étape, jamais `attempt`. Le compte doit survivre à une reprise (relu dans ce qui est déjà enregistré ; aucune migration). Test rouge : panne, panne, dessin impossible → nouvel essai, pas de retrait. Une police non chargée (`packages/visuals/src/modeles/controle.ts`) est une panne, pas un texte illisible.
2. **Renvoi pur : règle fermée** (`schemas-livre.ts:63-70`). Une phrase n'est supprimée que si elle est ENTIÈREMENT un renvoi. Toute virgule, « et », « puis », « pour », « avant », « après », deux-points, point-virgule, second verbe ou mot hors de la forme exacte → la phrase est GARDÉE et signalée. Remplacer les « 12 à 20 mots quelconques » par des formes exactes de renvoi. Tests : « Regarde le schéma et débranche ton disque avant de continuer. » et « Regarde le schéma puis note tes trois copies sur une feuille. » restent, avec un signalement ; les quatre phrases du premier rapport gardent leur résultat. En cas de doute : garder.
3. **Régénération** (`visuals.ts:741, 745, 830`) : un dessin impossible ou une mauvaise figKey compte un essai ; retrait après trois seulement.
4. **Tout retrait laisse une trace lisible** : un AppEvent à CHAQUE retrait, avec la raison, en phrase simple ; adapter le test `:871`. Ajouter une phrase pour `CONTROLE-SCHEMAS` dans `apps/studio/src/lib/narration.ts`, plus un test qui vérifie que toute étape du plan `clarte-1` a sa phrase.
5. **Graphiques** (`visuals.ts:220-233`) : même ordre sûr que les schémas (fichier temporaire, `approved` remis à faux, renommage), avec test.
6. **Reprise juste après « replier-sur-gabarit »** (`visuals.ts:811`) : retirer sans régénérer, donc sans repayer.
7. **Empreinte** (`visuals.ts:979`) : calculée sur le texte APRÈS les retraits de l'étape, pour ne pas rejuger un schéma non ciblé.
8. **Verdict `passed: true` avec une décision autre que « accepter »** : même réponse sur le moment et à la reprise, par une seule fonction : refusé.
9. Figure refusée par I2 puis reproposée en nouvelle édition : limite acceptée, l'écrire dans D-197. Corriger le corps de la PR (le piège chiffre-schéma est fait).

## PR 63, deuxième passage

Tête relue : `c6c79a84`. Relecture Opus : NON. Les points 2 et 4 à 11 sont faits ; le point 1 est partiel. Simulation : réel 6 $, connu 1 $ dans trois cas.

**Arbitrage du pilote.** Principe : après une coupure, l'argent connu n'est jamais inférieur à l'argent dépensé. Trop compter est accepté dans des bornes écrites ; oublier ne l'est pas.

1. **Bloquant. La marque est posée AVANT l'envoi de l'archive** (`scripts/lib/ecrire-livre/sauvegarde-livre.ts:160-169`). Aujourd'hui l'archive est envoyée, relue, puis marquée : si la machine meurt entre les deux, si la marque est refusée une fois ou si la relecture échoue une fois, l'archive reste restaurable sans marque et la reprise ajoute 0 $. Marque impossible = pas d'envoi et sauvegarde en échec. Une marque sans archive reste ignorée. Trois tests rouges d'abord (mort entre envoi et fin, marque refusée une fois, relecture impossible une fois), chacun allant JUSQU'À la restauration et comparant l'argent réel à l'argent connu. Le test « marque impossible = sauvegarde en échec » doit lui aussi aller jusque-là. Adapter le test « la première sauvegarde est déposée AVANT la marque » et D-194 : c'est un changement de règle décidé ici, pas un affaiblissement.
2. **Base de l'enveloppe trop haute** (`sauvegarde-livre.ts:148`, `garde-depense.ts:238-240`). Un appel soldé entre la mesure et la copie de la base fait que l'archive contient moins que la base notée. Relire après la copie et garder, ligne par ligne, le plus petit des deux montants ; une ligne absente d'une des deux lectures compte 0. Test rouge : réserve de 5 $ soldée à 1 $ pendant la copie. Corriger la phrase de D-194 et de l'en-tête du fichier.
3. **Archive récente illisible** (`ouvertures.ts:26-37`). La règle « une coupure = une provision » devient : une provision par archive PRÉSENTE dans le dépôt, marquée ouverte, à partir de l'archive restaurée (comprise). Retour de S2 illisible à S1 = deux provisions. Le test qui fige l'ancienne règle est changé, avec la raison dans D-194. Vérifier que les coupures successives restent couvertes et qu'une même marque n'est jamais comptée deux fois.
4. **Reprise sans aucun appel payant** (`ecrire-livre.ts:186-208`, dépôt de l. 229). Si l'étape sort sans avoir lancé d'appel payant depuis la marque, sa marque est fermée, sinon dix reprises vides épuisent 60 $ fictifs. Fermer seulement quand c'est prouvé par le compteur de la garde ; dans le doute, laisser ouverte. Test : cinq reprises vides après une coupure = une seule provision ; test inverse : un appel lancé = marque laissée ouverte.
5. **Un refus qui termine le travail** (`ecrire-livre.ts` l. 189, 207, 229) : le sauvegarder si c'est simple, sinon l'écrire clairement dans D-194 comme limite.
6. `docker` et `tar` ne reçoivent plus `GH_TOKEN` (`executeur.ts:11-16`).
7. Test général : suites tirées au hasard à graine fixe (appel réservé, soldé, sauvegarde, échec d'envoi, de marque, de relecture, coupure, archive illisible, reprise), au moins 2 000 suites, qui vérifie après chaque reprise : argent connu ≥ argent réel. Il doit rougir si l'on retire le point 1, 2 ou 3.

## PR 56, sixième passage

Tête relue : `cc8aa89f`. Relecture Opus : NON (huit familles de dates ou durées fausses encore acceptées). Cinq passages ont élargi une règle qui tente de PROUVER une date à partir d'une phrase libre ; chaque passage laisse un trou. On change donc de méthode, et on simplifie.

**Arbitrage du pilote. Aucune correction qui touche un nombre ou le temps n'est posée automatiquement.** Elle devient une proposition claire, que l'auteur accepte ou refuse. Ce passage remplace les quatrième et cinquième.

1. **Règle unique.** On compare la ligne avant et après, mot à mot (la comparaison existante est gardée). Une correction est « à valider » dès que l'une de ces conditions est vraie :
   - un mot retiré, ajouté ou remplacé contient un chiffre, est un nombre en lettres, un nombre romain, un symbole de quantité (%, €, °…) ou un mot du temps ;
   - la même PHRASE (avant ou après) contient un mot du temps et le changement porte sur autre chose qu'un nom propre ou la typographie ;
   - un mot ajouté qui n'est pas un mot-outil (article, préposition, conjonction, auxiliaire : liste courte et fermée) n'est pas présent dans le fait cité ;
   - un mot-outil de temps, d'ordre ou de négation change (avant, après, depuis, jusqu'à, ne, pas, plus, sans, jamais ; before, after, since, until, not, no, never…) : ces mots ne font PAS partie des mots-outils libres ;
   - aucun fait n'est cité, ou la langue du livre n'est ni le français ni l'anglais.
   Dans le doute : « à valider ».
2. **Ce qui reste automatique** : un nom propre ou un terme corrigé d'après le fait cité, la typographie, et la suppression d'une phrase entière selon les règles existantes (inchangées).
3. **Nouveau motif `a-valider`.** Il ne se confond pas avec un échec. `ConstatNonCorrige` porte alors, en champs et pas seulement dans une phrase : position du chapitre, passage exact, proposition, identifiant et phrase du fait cité (ou « aucun »), source si connue. Tout ce qu'il faut pour qu'un écran affiche « avant / après / preuve » et deux boutons. Une proposition impossible à poser telle quelle (passage introuvable, zone protégée) garde son motif actuel.
4. `verifierCorrections` : un constat `a-valider` reste dans `restants` et l'état n'est jamais `reussi` tant qu'il n'est pas tranché.
5. **Supprimer le code devenu inutile** : `porteDuTemps`, dates canoniques, lecture du fait, gel des voisins, règles d'années. Garder le lexique du temps et des nombres (union de toutes les langues servies, quelle que soit la langue du livre ; heures abrégées « h », « min », nuits, siècles, « ans », quinquennat et semblables compris) : il ne sert plus qu'à envoyer vers « à valider », un oubli y est donc moins grave, car la condition « mot ajouté absent du fait » reste derrière. Si un fichier devient vide, le retirer.
6. **Tests.** Tous les contre-exemples accumulés depuis le premier passage, dont B1 à B8 et les « plus rares » ci-dessous, rendent `a-valider`. Les anciens tests qui attendaient une date posée automatiquement attendent maintenant `a-valider` : changement de règle décidé ici, à écrire dans D-190, pas un affaiblissement. Test général à graine fixe, au moins 2 000 lignes françaises et anglaises : aucune correction posée ne change un nombre ni un mot du temps, aucune n'ajoute un mot plein absent du fait. Il doit rougir si l'on retire une seule condition du point 1 ; le vérifier condition par condition et l'écrire dans PROGRESS.md.
   Contre-exemples du sixième passage : « en 1450 » → « en 1500 » avec « tiré en 1500 exemplaires » ; « le 4 mai » → « le 5 mai » avec « du lundi 3 au mercredi 5 mai 2021 » ; « mars 2019 » → « mars 2021 » avec « opened before March 2021 » ; « en 1205 » → « en 1250 » avec « built in 1250 BC », « B.C. », « BCE », « en -1250 » ; « Deux ans et demi plus tard » → « plus tôt » ; « Ten years or so later » → « earlier » ; « une dizaine de longues années » → « une trentaine » ; « n'a pas ouvert en mars 2021 » ; « Bulletin 4 (mars 2021) » ; « Du 3 au 2021-03-04 » ; « en 799 » → « en 800 » ; « mil neuf cent douze » → « treize » ; « 2 h » → « 3 h » ; « 90 min » → « 95 min » ; « trois nuits » → « cinq nuits » ; « quinquennat » → « septennat » ; « Zehn Jahre später » → « früher » ; « 30 salles » → « 40 salles ».
7. **D-190 réécrite, courte** : règle, motif, ce qui reste automatique, limites. Retirer de DECISIONS.md et PROGRESS.md les trois lignes hors sujet changées par le formateur.

**Pour 5.5-B** : les constats `a-valider` sont enregistrés avec leurs champs et montrés dans la page de qualité du livre (avant, après, preuve, « Accepter » / « Garder mon texte »). Accepter pose le texte exact affiché, puis fait relire le chapitre. Un livre n'est pas déclaré prêt tant qu'il en reste.

## PR 64, troisième passage

Tête relue : `b07df47d`. Relecture Opus : NON. Aucune acceptation indue (4 000 parcours simulés), migration et ancienne chaîne correctes. Restent deux impasses sans bouton, après une retouche à la main pendant une pause.

**Arbitrage du pilote.** Principe : en `clarte-1`, un texte n'est jugé que par des verdicts portant SON empreinte, et le livre ne s'arrête jamais pour un arbitrage sans au moins un refus réel que l'auteur peut trancher.

1. **D1, relecture d'un texte retouché** (`apps/worker/src/tribunal.ts:625`). Le repli `refus.length > 0 ? refus : derniers` est supprimé. Quand les boucles sont épuisées et qu'au moins un juge bloquant n'a aucun verdict pour l'empreinte du texte courant, on fait UNE boucle de relecture : numéro de boucle suivant, appel des seuls juges qui n'ont pas encore jugé ce texte, AUCUNE correction ni réécriture payée. Cela vaut aussi s'il existait des refus sur l'ancien texte : l'auteur a peut-être retouché pour y répondre, et un accord donné pour l'ancien texte ne compte pas. Ensuite : tous acceptent → convergence ; au moins un refuse → arbitrage des refus de CE texte, avec leurs boutons. Une relecture par empreinte au plus : seule une nouvelle retouche humaine peut en ouvrir une autre. Coupure pendant la relecture : la reprise n'appelle que les juges manquants. Les gardes d'argent et de quota s'appliquent comme ailleurs. Si la liste des refus à arbitrer est vide malgré tout, c'est une erreur de programme : échec explicite de l'étape, jamais une pause qui nomme des juges ayant accepté.
2. **D3, un seul départage.** Le verdict décisif d'un juge est choisi par UNE fonction de `packages/shared/src/pivot/etat-juges.ts` : empreinte du texte courant d'abord, puis `loop` décroissant, `createdAt` décroissant, `id` décroissant. Utilisée par le tribunal (l.1528), l'écran (`apps/studio/src/lib/verdicts.ts:201`), `scripts/arbitrer-chapitre.ts` et `arbitrateVerdicts`. L'accord est posé sur l'identifiant du verdict rendu par `verdictsArbitrables`, jamais sur un verdict déjà accepté ; un accord visant un verdict qui n'est plus décisif est refusé avec un message clair. L'ancienne chaîne garde ses décisions (test d'or).
3. **D2** (`apps/worker/src/run.ts:762`) : `ecarterChapitreUn` neutralise aussi `W3:chapitre:1:entree`. Vérifier par recherche que toute clé d'étape du chapitre 1 créée par cette PR est couverte.
4. **D4** (`tribunal.ts:753-754`) : le message d'arbitrage nomme exactement les juges rendus par `verdictsArbitrables` pour le texte gardé ou restauré.
5. **Normalisation** : l'empreinte d'un texte retouché dans le Studio, puis enregistré, relu ou restauré, est la même à chaque lecture. Prouver par un test avec espaces finaux, fins de ligne Windows et apostrophes ; sinon normaliser dans `empreinteTexte`, au même endroit pour tous.
6. **Tests rouges d'abord** : scénarios A et B de D1 ; retouche avec un refus en cours ; D3 dans les deux ordres de lignes ; D2 ; D4. Scénario A : converger en boucle 3, retoucher pendant une pause, reprendre. Scénario B : L12 et H acceptent en boucle 3, quota sur X, retouche, reprise. Puis un test général à graine fixe, au moins 2 000 parcours (refus, quotas, coupures, retouches, accords, restaurations) : aucune convergence avec un juge bloquant en refus ou jamais entendu sur le texte final ; aucun arrêt pour arbitrage sans bouton ; mêmes listes pour le tribunal, l'écran et le script ; aucun appel payé deux fois pour le même juge et la même empreinte ; tout parcours finit.
7. D-196 mise à jour, courte : relecture d'un texte retouché et règle de départage.

## PR 61, finitions

Tête relue : `8e6f5c0`. Relecture Opus : OUI, aucun défaut bloquant. Ces finitions se font pendant l'attente du contrôle complet, sans rien changer d'autre.

**Arbitrage du pilote.**

1. **Renvoi à un schéma retiré** (`apps/worker/src/clarte/schemas-livre.ts:169-185`) : la phrase n'est supprimée que si elle est SEULE dans son paragraphe, que ce paragraphe n'est pas un élément de liste, et qu'aucune autre balise `{{fig:` ne se trouve dans ce paragraphe ni dans le précédent ou le suivant (hors celle du schéma retiré). Dans tous les autres cas : texte gardé et doute signalé. Tests : « 1. Regarde le schéma ci-dessous. / 2. Débranche… », « Regarde le schéma. Il montre les trois copies. », « Tu hésites ? Regarde le schéma ci-dessous. », deux schémas autour de la même phrase, en français et en anglais.
2. **Panne de mesure à I2** (`apps/worker/src/execute.ts`, vers 1294-1300, et `rappelDeLEchec`, l. 316) : une panne de l'outil n'est jamais ajoutée à la demande suivante ; la réponse déjà payée est relue. Tests : « panne, bon dessin » et « panne, panne, bon dessin » = 1 appel payé. Reconnaître la panne par un type d'erreur, pas par le texte du message.
3. **Navigateur mort** (`controle.ts`, `partage ??=`) : oublier le navigateur partagé si son lancement échoue ou s'il se déconnecte ; l'essai suivant en relance un. Test avec un faux lanceur.
4. **Graphique** (`visuals.ts`, vers 1330) : une régénération coupée relit la réponse payée ; l'`AppEvent` dit « Graphique » pour un graphique.
5. **`rendreSchemaClarte`** (`visuals.ts:664`) : même règle des trois essais qu'ailleurs avant un retrait.
6. **Juge de couverture** (`runCoverJudge`, vers 2177) : `passed: true` avec une décision autre que « accepter » = refusé, en `clarte-1` seulement si l'ancienne chaîne en dépend (le dire dans D-197).
7. **Tests manquants** : police illisible par le VRAI contrôleur (`packages/visuals/src/modeles/controle.ts:153`) ; `approved` remis à faux par `runChartRender` (`visuals.ts:413`) ; empreinte pour `CONTROLE-SCHEMAS`. Chacun doit rougir quand on retire la ligne protégée.

## PR 56, septième passage

Tête relue : `9990293`. Relecture Opus : NON. Ce passage REMPLACE les conditions 1 à 5 du sixième ; le motif `a-valider` et ses champs restent.

**Cause.** Le code cherche ce qui est dangereux et pose tout le reste. Un danger oublié est donc posé en silence (« isn't » retiré, « 5 » devenu « -5 », « peut-être » retiré, « des 1950 » devenu « dès 1950 »). **On inverse : une correction n'est automatique que si elle entre dans une liste fermée de cas sûrs. Tout le reste est « à valider ».** Aucun lexique ne peut plus rendre une correction automatique ; un lexique ne sert qu'à envoyer en plus vers « à valider ».

**Arbitrage du pilote.** Les trois seuls cas automatiques :

1. **Typographie.** Après une normalisation écrite en une seule fonction, l'avant et l'après sont identiques caractère par caractère. La normalisation ne touche que : guillemets droits, courbes et français ; apostrophe droite et courbe ; espaces insécables, fines ou répétées ; espace avant `; : ! ? »` et après `«` ; « ... » et « … » ; « oe » et « œ ». Elle ne touche jamais la casse, les accents, les tirets, la virgule ni le point. Si un caractère modifié touche un caractère `\p{N}` (voisin immédiat, ou séparé par une espace), c'est « à valider ».
2. **Orthographe d'un nom propre.** UN seul bloc modifié, UN seul mot remplacé par UN seul mot ; les deux commencent par une majuscule, sans chiffre ; ils font au moins 4 lettres ; ils diffèrent d'une seule lettre (ajoutée, retirée ou remplacée), ou seulement par des accents ; le nouveau mot figure tel quel dans la phrase du fait cité et l'ancien n'y figure pas ; le mot n'est pas en début de phrase (abréviations « M. », « Mr. », « Dr. » comprises), ou bien l'ancien mot figure aussi ailleurs dans le chapitre avec sa majuscule hors début de phrase ; aucun des deux n'est dans le lexique du temps. Langue du livre fr ou en, fait cité existant.
3. **Suppression d'une phrase entière**, avec ses règles actuelles, inchangées.

Un terme commun corrigé, un mot retiré, un accent sur un mot commun, un mot-outil changé : « à valider ».

4. **Contrat `aValider`** : rendre aussi l'ancre unique déjà calculée (`before`, `after`, CF:571), pour que « 250 euros » ne touche jamais « 1 250 euros ». Une correction automatique qui chevauche la phrase d'une proposition en attente est retenue et devient elle aussi « à valider ».
5. **Code** : supprimer ce que cette règle rend inutile (conditions, `ORDRE_NEGATION`, mots-outils, romains…). Garder le lexique du temps pour le cas 2 seulement. Le module doit devenir nettement plus court.
6. **Tests.** Un test par contre-exemple B1 à B4, I1, I2 et par mineur de la relecture (tous « à valider »), dont le signe « - » retiré par erreur au sixième passage et le mot du temps hors du passage cité. Des tests positifs : guillemets, apostrophes, « Dupond » → « Dupont ». Test général à graine fixe, au moins 2 000 corrections (remplacer, ajouter, retirer, permuter des mots ; signes, séparateurs, accents, contractions anglaises ; fr et en) : toute correction posée seule doit appartenir à l'un des trois cas selon un oracle écrit à part, sans appeler le module. Chaque condition des cas 1 et 2 retirée seule doit faire rougir au moins un test ; donner la liste des mutations essayées dans PROGRESS.md.
7. **D-190** réécrite courte : liste fermée, trois cas, limite assumée (« un nom mal orthographié d'une lettre, remplacé par un autre nom voisin présent dans le fait »), et conséquence : plus de propositions à valider, aucune altération silencieuse.

Liste des contre-exemples (à recopier en tests) : « Smith isn't guilty. » → « Smith is guilty. » ; « can't » → « can » ; « He cannot swim » → « He can swim » ; « 5 degrés » → « -5 degrés » et l'inverse ; « 1,5 kg » → « 1-5 kg » ; « 1,200 » → « 1.200 » ; « 30 m² » → « 30 m³ » ; « ½ litre » → « ¼ litre » ; « 10⁶ » → « 10⁹ » ; « ≥ 5 » → « ≤ 5 » ; « Il est peut-être coupable » → « Il est coupable » ; « presque mort » → « mort » ; « La fausse signature » → « La signature » ; « The alleged killer » → « The killer » ; « He hardly spoke » → « He spoke » ; « Environ 300 soldats » → « 300 soldats » ; « La plupart des élèves » → « Les élèves » ; « Nul témoin » → « Un témoin » ; « Il y vit des 1950. » → « Il y vit dès 1950. » ; « pêcheur » → « pécheur » ; « tué » → « tue » ; « En 1450, M. Dupont a ouvert la salle. » → « la halle » ; « En 799 Dupont ouvrit la salle » → « la halle » ; « eleventh » → « twelfth » ; « twenties » → « thirties » ; « Noël » → « Pâques » ; « Moyen Âge » → « Renaissance » ; « des morts » → « des milliers de morts » ; « 30 km » → « 30 m » ; « riche et célèbre » → « riche ou célèbre » ; « Son père » → « Leur père » ; « Dupont a battu Durand » → « Durand a battu Dupont » ; « Paris » → « Lyon ».

## PR 56, huitième passage

**Arbitrage du pilote.** Relecture Opus de `2976619` : NON. Le cas « nom propre » fuit encore (« — Votre frère » devient « — Notre frère », « XVIIe siècle » devient « XVIIIe siècle »). Reconnaître un nom propre à coup sûr demande de comprendre la phrase : on ne répare plus ce cas, **on le supprime**. Cette section remplace le cas 2 du septième passage ; le reste tient.

1. **Deux cas automatiques seulement** : typographie, suppression d'une phrase entière. Toute correction d'un nom propre, même d'une lettre, est « à valider ». Supprimer le code devenu inutile (`nom-un-mot`, `debutDePhrase`, recherche « ailleurs dans le chapitre », lexique du temps s'il ne sert plus) et ses tests ; « Dupond » → « Dupont » devient un test « à valider ».
2. **Typographie** : retirer l'équivalence « oe » / « œ » (« coefficient », « poem »). Restent guillemets, apostrophes, espaces et « … », jamais à côté d'un chiffre.
3. **Voisinage d'une proposition en attente** : comparer au PARAGRAPHE entier (la ligne), plus à la phrase. Toute correction automatique, suppression comprise, dans un paragraphe qui porte une proposition en attente est retenue. Plus de découpage à « M. ».
4. **Suppression d'une phrase** : si les bords de la phrase sont incertains (abréviation ou lettre seule suivie d'un point, dans la phrase ou juste avant), elle est « à valider ».
5. **Ancre** : unicité vérifiée sur le texte APRÈS les corrections automatiques ; si l'ancre n'y est plus unique, l'élargir, sinon ne pas poser la correction automatique qui la rend ambiguë. Le champ `proposition` garde la proposition d'origine, avant élargissement.
6. **Tests** : remettre les contre-exemples retirés du fichier (« XIVe » → « XVe », « avant » → « après », allemand, BC…) ; tous les contre-exemples jouent aussi à travers `preparerCorrections` ; ajouter ceux de cette relecture (tiret de dialogue, guillemet fermant, gras, « plan B. », siècles et rois en chiffres romains, « Million » → « Billion », « M. Martin » dans la phrase, ancre rendue double). Oracle du test général réécrit à partir de la règle : hors suppression, les lettres et les chiffres du texte (tout sauf guillemets, apostrophes, espaces et points de suspension) sont identiques avant et après. Combler les cinq trous de mutation : virgule, `{ chapitre: contenu }`, ligne entière plutôt que passage, retenue de proche en proche, position du chapitre.
7. En-tête de `corrections-faits.ts` (lignes 11 à 15) et D-190 mis à jour, courts. Le module doit nettement raccourcir.

## PR 61, dernières corrections

**Arbitrage du pilote.** Vérification des finitions à `ba43154` : NON, un défaut bloquant créé par la finition 4. Principe : une réponse payée n'est relue que si elle n'a pas déjà été jugée mauvaise.

1. **BLOQUANT, graphique régénéré** (`apps/worker/src/visuals.ts`, `regenererVisuel`, ~1300-1360) : la clé fixe `<étape>:regen` ressert sans fin une réponse au chiffre non sourcé. Une clé par essai, comme `regenererSchemaClarte` (~760) ; `neutraliserReponses` avant de lever l'erreur sur `violations` ; relecture réservée à `clarte-1`, l'ancienne chaîne garde exactement son comportement d'avant. Deux tests rouges d'abord : chiffre non sourcé puis reprise = nouvel appel ; deux reproches identiques de suite = deux appels I3.
2. **Renvoi à un schéma retiré** (`apps/worker/src/clarte/schemas-livre.ts`, `chercherRenvoi`, ~160-200) : une autre balise `{{fig:` dans le MÊME paragraphe que la balise retirée interdit aussi la suppression. Une phrase indentée sous une puce est dans la liste, donc gardée. Un test pour chaque, plus un qui protège la garde `ELEMENT_DE_LISTE` (ou retirer cette garde si elle ne sert à rien).
3. **Trois essais au rendu** (`visuals.ts:665-695`) : compter les refus dans `output`, comme à I2, pas `StepState.attempt`. Test : `attempt` déjà à 3, premier vrai refus = pas de retrait.
4. **Juge de couverture** (`runCoverJudge`) : en `clarte-1`, enregistrer dans le verdict la décision effective (`passed: false` si la couverture est refusée), puisque la console compte `passed`. Test.
5. **Police absente** (`packages/visuals/src/modeles/controle-police.test.ts`) : un cas réel où la police manque, avec le type `PoliceNonChargeeError` attendu ; il doit rougir si l'on retire le `policeAbsente` du script de mesure.
6. Jouer `schemas.integration.test.ts` sur un PostgreSQL et un Redis installés en paquets locaux, et dire le nombre de tests exécutés. D-197 mise à jour, courte.

## PR 56, neuvième passage

Relecture Opus de `cd2af2b` : NON, un seul bloquant. La suppression automatique coupe encore au mauvais endroit : « Mr. », « Prof. », « av. », « Le 3. », « … », tiret de dialogue ou puce emportés, gras non refermé.

**Arbitrage du pilote.** Reconnaître une fin de phrase demande de comprendre la phrase : on n'allonge pas la liste, on retire le cas. **Une seule correction automatique : la typographie.** Cette section l'emporte sur les passages précédents.

1. **Toute suppression est « à valider »**, phrase entière comprise. La proposition dit clairement qu'il s'agit d'une suppression et montre le passage exact.
2. **Supprimer le code devenu inutile** : abréviations, bords de phrase, équilibre des marqueurs, `incertain`, `positionsARelire` s'il ne sert plus. `corrections-faits.ts` (914 lignes) doit vraiment raccourcir ; dire le nombre de lignes avant et après.
3. **Adresses** : aucune correction typographique dans une adresse web ou un e-mail (« http://a.fr » ne devient jamais « http ://a.fr »). À valider.
4. **Bonne correction écartée** : quand l'ancre d'une proposition n'est plus unique, retenir la correction automatique dont le retrait rend l'ancre unique, pas la première du chapitre. Le motif nomme la vraie cause.
5. **Tests** : un test par exemple de la relecture (tous « à valider », texte inchangé après les corrections automatiques) ; virgule ajoutée ou retirée (« Viens manger, Paul. » et « Viens manger Paul. ») ; mutations restées vertes (ancre plus unique, correction retenue, contrôle `rejouee`). L'oracle se durcit : après les corrections automatiques, lettres, chiffres, points, virgules et tirets sont identiques, sans exception. Les anciens tests de suppression automatique deviennent des tests « à valider » ; aucun n'est retiré.
6. **D-190, en-tête et PROGRESS.md** courts et à jour.

## PR 64, quatrième passage

Relecture Opus de `3da6580` : NON, un bloquant (B1), créé par le dernier commit. Les points du troisième passage restent valables.

**Arbitrage du pilote.** Principe : une boucle jouée laisse toujours sa trace en base, même quand ses verdicts sont resservis.

1. **B1** (`apps/worker/src/tribunal.ts`, branche `archive`, ~775-805) : un verdict resservi depuis une autre boucle n'écrit aucune ligne, donc `derniereBoucleTous` reste à 1 et une reprise repaie W1 et W3, parfois en réécrivant un texte accepté. En `clarte-1`, si `archive.loop < boucle`, écrire une ligne `Verdict` à la boucle courante qui recopie note, charges, `passed`, `humanOverride` et `textHash`, sans appel au modèle. Rejouable sans doublon après une coupure. Vérifier que `decideAvant`, `verdictsArbitrables`, le studio et le calcul de la meilleure version restent justes avec ces lignes recopiées.
2. **Test rouge d'abord** : L12 et H refusent, W1 et W3 s'abstiennent, arbitrage ; puis trois reprises simples, puis OUI sur un seul juge. Attendu : 0 appel, texte inchangé.
3. **Parcours** : tirer aussi des abstentions (`unaddressed` non vide, texte identique) ; compter les passes payées après arbitrage (attendu 0) ; adapter le contrôle des doublons aux lignes recopiées, en comptant les APPELS par juge et par texte.
4. **Durée** : le test actuel dure ~7 min. Jouer les 2 000 parcours ou plus sur une base simulée en mémoire (test unitaire), et au moins 200 sur PostgreSQL, sous 90 secondes. Même graine fixe, mêmes assertions dans les deux. C'est une décision du pilote, à écrire dans D-196.
5. **m1** : le bloc de relecture (l.666) est limité à `clarte` ; l'ancienne chaîne garde exactement son comportement. Test.
6. **m2** (l.483-537) : retour exact à un ancien texte. En `clarte`, exiger `derniereBoucle === derniereBoucleTous`. Test.
7. **m5** : le message d'arbitrage dit le vrai nombre de boucles. m3 et m4 : une ligne chacun dans D-196 comme limites connues.

## PR 63, finitions

Audit Opus de `31bf260` : OUI, aucun bloquant, aucune sous-estimation sur environ 1 300 suites au hasard. Finitions à faire avant le contrôle complet.

**Arbitrage du pilote.**

1. **M1, provisions qui s'empilent** (`scripts/lib/ecrire-livre/sauvegarde-livre.ts`, ~247 et ~256-275) : `reprendre` dépose une archive marquée ouverte et ne ferme jamais cette marque. Si l'étape `ecrire` sort avant `ouvrir`, chaque relance ajoute 6 $ (5 $ réels deviennent 66 $ connus et le livre se bloque au plafond). Correctif : à la fin de `reprendre`, une fois la nouvelle archive déposée, vérifiée et porteuse des provisions, fermer les marques posées par CE processus, et elles seules. Vérifier que `ouvrir` redépose toujours une archive fraîche et marquée avant le premier appel payant du même passage ; sinon, ne pas fermer.
2. **Test rouge d'abord** : 5 $ réels, une coupure, puis 11 relances sorties avant `ouvrir` : les provisions restent constantes. Et une relance qui écrit puis est coupée reste couverte.
3. **Simulation** (`simulation-argent.test.ts`) : ajouter des pannes pendant `reprendre` et `ouvrir`, des relances avec le MÊME numéro de passage, un vrai arrêt (plus aucune opération après) et une borne haute du surcoût : au plus une provision par archive présente et ouverte. Garder au moins 2 000 suites : le défaut du point 2 du deuxième passage n'apparaît que vers la 1 400e. Viser moins de 120 secondes en accélérant la base simulée, jamais en réduisant les suites.
4. **Reprise à vide** : un test à part rougit si les marques sont fermées sans preuve.
5. **M2** : ajouter `simulation-argent.test.ts` à `exigences` de `gate.yml`.
6. **M6** (`executeur.ts`) : `environnementSansSecrets` part d'une liste de variables AUTORISÉES (chemin, dossiers, langue, et ce dont `docker` et `tar` ont besoin), au lieu d'une liste d'exclusions. Test : un secret au nom inconnu ne passe pas.
7. **D-194** à jour : marque avant dépôt, une provision par archive ouverte, point 5 corrigé, et la limite chiffrée (dernière archive illisible ET un appel unique de plus de 12 $ environ : le connu peut manquer). Dire si un appel peut réellement atteindre ce montant avec les réserves actuelles, calcul à l'appui.

## PR 56, dixième passage

Relecture Opus de `ebd4e23` : NON. Sept points, un commit par point, test rouge d'abord. Les règles du neuvième passage restent en vigueur.

1. **Ancre restée double (bloquant)** : `corrections-faits.ts` l.740-763. Si aucune correction automatique ne rend l'ancre unique en étant retirée seule, `victime` vaut `undefined` et rien n'est écarté. Correctif : écarter en `passage-ambigu` toutes les corrections automatiques du chapitre dont la zone touche l'ancre ou la proposition (sinon la plus proche), recommencer ; s'il ne reste plus de correction et que l'ancre n'est toujours pas unique, retirer la proposition (motif `passage-ambigu`). Test : `"Voir Dupond ici.\n\nVoir  Dupond ici.\n\nVoir Dupond  ici."` avec un nom propre à valider et deux corrections d'espaces.
2. **Adresse coupée (bloquant)** : l.541. `ADRESSE` ne regarde que le passage et la proposition. Correctif : chercher les adresses (expression globale) sur la ligne entière (`ligneAvant`) ; dès qu'une adresse touche `[debut, fin[`, « à valider » sans typographie. Tests : morceau d'adresse avec `?`, avec `;`, et sans préfixe (`exemple.fr/page?ref=abc`).
3. **Point 2 du neuvième passage pas fait** : l.104-118, 289-320, 505-540. Retirer `ABREVIATIONS`, `pointAbrege`, `desequilibre`, le refus « point au milieu d'une phrase » et `garderPonctuationFinale` : la proposition de W5 passe telle quelle en « à valider ». Garder seulement le refus du double point s'il sert encore. Donner le nombre de lignes avant/après.
4. **Documents** : PROGRESS.md et D-190 remis d'accord avec le code (abréviations, équilibre, ancre toujours unique).
5. **Test sans preuve** : « rejouée, correction automatique » (l.1690 environ). Prendre une correction automatique dont l'`after` brut contient le `before`, et montrer qu'il rougit quand on neutralise `rejouee`.
6. **Couverture perdue** : remettre un test où une correction automatique rend l'ancre d'une autre double et est élargie (l.721-727), avec deux corrections typographiques dans des paragraphes différents.
7. **Oracle** : `a-valider.general.test.ts` joue aussi des cas par `preparerCorrections` (adresses partielles, `?` et `;`), avec la même assertion : lettres, chiffres, signes et adresses identiques après les corrections automatiques.

Note pour les tests locaux : `@bookforge/shared` doit être résolu (installer les dépendances à la racine).

## PR 64, cinquième passage

Relecture Opus de `aba3779` : NON. B1 est corrigé et prouvé, m2 aussi, l'argent est sûr. Restent 6 points.

**Arbitrage du pilote.**

1. **Durée (point 4 du quatrième passage, pas fait)** : remettre 2000 parcours par défaut dans `parcours.integration.test.ts` tant que la version en mémoire n'existe pas. Puis sortir la fonction `parcours` et ses assertions dans un module commun ; l'utiliser (a) dans un test UNITAIRE avec un faux client Prisma en mémoire (`verdict` findMany/create/updateMany, `llmCall`, `stepState`, `pipelineRun`, sauvegarde du chapitre, même passerelle simulée), 2 000 parcours ou plus, graine 20261220 ; (b) dans le test PostgreSQL avec 200 parcours et un délai de 90 000 ms. Mêmes assertions des deux côtés. Le test unitaire va dans `exigences` de `gate.yml` s'il y a une liste pour les unitaires, sinon rien.
2. **m1, test sans preuve** (`tribunal-reprise.integration.test.ts` ~1371) : créer les `deps` hors du `try`, attendre exactement `ILLEGAL_TRANSITION` (« Boucle de Tribunal épuisée »), puis `appels(deps, TOUS_LES_JUGES) === 0` sur ces `deps`, `pausedReason` et statut du run inchangés.
3. **m3 et m4 dans D-196**, une ligne chacun, comme limites connues : m3 = si l'auteur revient exactement à l'ancien texte après un accord, le juge concerné peut être repayé (l'accord change d'empreinte) ; m4 = si le worker s'arrête entre l'accord et la relance, la commande rejouée échoue (« déjà accepté ») et le run reste en pause ; `resume-run` accepte `paused_user`, donc pas d'impasse.
4. **Contrôle « un appel par juge et par texte »** (`parcours.integration.test.ts` ~548) : isoler exactement le texte du chapitre dans le prompt (bornes du gabarit) et prendre la clé `${juge}|${empreinteTexte(texteDuChapitre)}`, sans signature ni suite du prompt. Test : il rougit si un juge est payé deux fois sur le même texte.
5. **m5, cas restant** (`tribunal.ts` ~457) : passer `clarte && derniereBoucle > MAX_JUDGE_LOOPS` à `demanderArbitrage` dans la branche « `derniereBoucle >= MAX_JUDGE_LOOPS` ». Test : relecture complète refusée, puis reprise simple : le message garde « et une relecture du texte retouché ».
6. **Boucle sans changement (décision du pilote, argent)** : en `clarte` seulement, si après les passes le texte est identique et qu'aucune passe n'a rien changé (toutes abstenues), ne pas rejouer W1 et W3 sur le même texte : demander l'arbitrage tout de suite. L'ancienne chaîne garde son comportement. Test rouge d'abord (toutes les passes s'abstiennent : une seule boucle payée, puis arbitrage). Une ligne dans D-196.

Un commit par point, test rouge d'abord, aucune nouvelle PR, Prettier sur les fichiers touchés.

## PR 56, onzième passage

Relecture Opus de `fdefbc2` : NON, un seul bloquant. Les 7 points sont faits, 278 tests verts, chaque mutation rougit son test.

**Arbitrage du pilote.**

1. **Bloquant, débuts d'adresse** (`corrections-faits.ts` ~121, `ADRESSE`) : seuls `http`, `https`, `ftp` et `www` sont reconnus. « Voir  git://depot.fr/x ici. » devient « git ://… », « tel:+33123 » devient « tel :+33123 ». Élargir : `\b\p{L}[\p{L}\p{N}+.-]*:\/\/\S+` et `\b(?:mailto|tel|sms|geo|urn|data|magnet|xmpp):\S+`. En plus, dans `toucheUneAdresse` : un `:` collé à un caractère autre qu'une espace (`/`, `+`, chiffre, lettre) au bord du passage → « à valider ». Tests : `git://`, `tel:`, `mailto:` dans les tests du point 2 et dans l'oracle de `a-valider.general.test.ts`.
2. **Contrôle final des ancres** (boucle ~628-739) : après la boucle, refaire un contrôle de chaque ancre en attente sur le texte corrigé ; si l'une est double, retirer la proposition en `passage-ambigu` (le motif existant). La branche ~711-720, qui ne peut pas s'exécuter, est retirée ou devient ce contrôle final. Test qui force le cas (borne de boucle épuisée, par exemple en la rendant injectable dans le test).
3. **Double ponctuation** (~465-470) : refuser aussi devant `?`, `!`, `…` (`/[.!?…]/.test(contenu.charAt(fin))`), avec un test ; motif ou détail « double ponctuation » au lieu de `phrase-incomplete` si le type le permet sans toucher `packages/shared`, sinon le détail seulement.
4. **Point 5 du dixième passage** : ajouter le même cas passé par `preparerCorrections` si c'est simple ; sinon le dire dans PROGRESS.
5. **D-190 et PROGRESS** : une demi-phrase par point, exactes (débuts d'adresse reconnus, contrôle final des ancres, double ponctuation).

Un commit par point, test rouge d'abord, Prettier sur les fichiers touchés.
