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
