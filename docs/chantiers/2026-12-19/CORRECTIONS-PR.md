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
