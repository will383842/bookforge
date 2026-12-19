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

## PR 21 · 3.3-a conversions (`claude/tache-3-3a-conversions`)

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
