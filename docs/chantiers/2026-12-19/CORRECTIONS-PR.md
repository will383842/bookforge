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
