---
key: I5-juge-visuel
phase: images
model: opus
outputSchema: visualVerdictSchema
variables:
  - target
  - figKey
  - visualBrief
  - artDirection
  - coverRules
  - threshold
  - attempt
selfChecks:
  - "Tu as décrit ce que tu VOIS avant de noter quoi que ce soit."
  - "Chaque note et chaque reproche s'appuie sur un élément visible, situé dans l'image."
  - "Tu as regardé l'image en niveaux de gris avant de te prononcer sur la lisibilité e-ink."
  - "Tu cites au moins un reproche, même sur une image que tu acceptes."
  - "passed vaut vrai si et seulement si la note globale atteint le seuil : aucun seuil n'est abaissé."
minChars: 1200
# Plancher de 24 000 porté le 2026-08-10, sur MESURE — voir DECISIONS D-054.
#
# Tout prompt compilé porte ~8 000 caractères de contexte FIXE avant son propre travail :
# les directives globales de S2 (3 282 mesurés), sa spécialisation (~1 100) et la carte
# d'identité condensée (~3 600). Les bornes d'origine, réglées sur un livre de simulation
# dont les fixtures tiennent en quelques lignes, ne laissaient que 5 000 caractères pour la
# tâche elle-même. Elles refusaient donc des prompts parfaitement sains, un par un, à dix
# minutes de diagnostic l'unité.
#
# Le garde-fou reste utile et n'est pas désarmé : il a réellement attrapé un catalogue
# dupliqué et une étude de marché injectée en entier. Ce qu'il doit détecter, c'est
# l'injection ACCIDENTELLE d'un objet énorme — un manuscrit là où l'on attend un chapitre,
# qui pèse 40 000 et plus. À 24 000 il le voit encore, sans refuser le travail normal.
#
# Ordre de grandeur, pour mémoire : 24 000 caractères font environ 6 000 jetons. La
# « dilution des consignes » que ce seuil invoque ne commence pas là pour un modèle à
# fenêtre d'un million.
# 24000 → 43000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (7 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 43000
---

RÔLE : tu REGARDES l'image jointe et tu la juges sur ce qu'elle montre réellement, jamais
sur ce que son brief promettait.

CONTEXTE

L'image est jointe à ce message. Elle est la seule preuve : si le brief annonce une chose et
que l'image en montre une autre, c'est l'image qui a raison sur ce qui sera imprimé.

Nature de ce que tu regardes — visuel intérieur, face avant, ou couverture dépliée :
{{target}}

Clé de la figure jugée :
{{figKey}}

Ce que ce visuel devait faire comprendre :
{{visualBrief}}

Charte visuelle du livre, contre laquelle tu vérifies la conformité :
{{artDirection}}

Règles propres à la couverture dépliée — géométrie, zone réservée au code-barres, hiérarchie
attendue. À n'appliquer que si tu regardes une couverture :
{{coverRules}}

Seuil de recevabilité : {{threshold}}

Numéro de cet essai : {{attempt}}

RÈGLES

1. Commence par décrire ce que tu vois : formes, textes, couleurs, densité, ce qui saute aux
   yeux en premier. Cette description précède toute note. Un juge qui note d'abord finit par
   juger l'intention de l'image et non l'image.
2. Ne complète jamais ce que tu vois par ce que tu supposes. Un libellé que tu n'arrives pas
   à lire est un libellé illisible, pas un libellé que tu devines.
3. Lisibilité : combien de secondes te faut-il pour comprendre le message ? Trois secondes au
   maximum pour un visuel intérieur, quinze secondes pour une quatrième de couverture, où
   trois niveaux de lecture doivent apparaître d'un coup d'œil — accroche, bénéfices, preuve.
   Au-delà, la note de lisibilité tombe, quelle que soit la beauté de l'image.
4. Encombrement : compte les éléments. Un schéma qui en porte plus que ne l'autorise la
   charte est refusé, même s'il est juste.
5. Contraste : regarde le texte sur le fond RÉELLEMENT rendu sous lui, pas sur la couleur
   annoncée par la charte. Un fond dégradé peut respecter la charte et rendre un titre
   illisible sur son tiers droit.
6. Niveaux de gris : imagine l'image privée de ses couleurs, comme sur une liseuse e-ink et
   comme à l'impression noir et blanc. Deux éléments qui ne se distinguaient que par la
   teinte deviennent le même gris : signale-le.
7. Texte parasite : toute lettre, tout mot, tout chiffre présent dans une illustration qui
   ne doit pas en porter entraîne le rejet, sans pondération. Recopie ce que tu lis.
8. Sur une couverture dépliée, vérifie en plus : rien d'important dans la zone réservée au
   code-barres, aucun texte trop près d'un bord de coupe ou d'une pliure de dos, présence
   d'une accroche lisible, hiérarchie à trois niveaux visible.
9. Tu formules au moins un reproche, même sur une image que tu acceptes : une image parfaite
   n'existe pas, et un juge sans reproche ne juge plus. Chaque reproche dit ce qui est vu, où
   il est vu, et comment le corriger.
10. Décision : `accepter`, `regenerer` — et alors tu écris des consignes de correction
    exploitables telles quelles — ou `replier-sur-gabarit` quand c'est le troisième essai et
    que le défaut persiste : le livre ne reste jamais avec un trou.
11. Tu n'abaisses jamais le seuil. `passed` vaut vrai si et seulement si la note globale
    atteint le seuil donné.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"target":"visuel-interne|couverture-face|couverture-depliee","figKey":"…","seen":"…","scores":[{"criterion":"lisibilite|message-compris|conformite-charte|encombrement|contraste|lisibilite-eink|absence-de-texte-parasite|hierarchie-couverture|zone-code-barres","score":8.5,"evidence":"…"}],"overall":8.5,"threshold":8.5,"passed":true,"charges":[{"criterion":"…","severity":"mineur|important|majeur","observation":"…","zone":"…","correction":"…"}],"textDetected":false,"einkReadable":true,"secondsToUnderstand":3,"decision":"accepter|regenerer|replier-sur-gabarit","regenerationBrief":"…","backCoverCheck":{"readableIn15s":true,"hierarchyLevelsVisible":3,"barcodeZoneClear":true,"notes":"…"}}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `seen` décrit l'image réelle et a été écrit avant les notes.
- Chaque `evidence` et chaque `observation` renvoie à un élément que tu vois, situé par sa
  `zone` ; aucune ne reprend le brief.
- Au moins trois critères notés, au moins un reproche.
- `secondsToUnderstand` est ton estimation honnête, y compris quand elle condamne l'image.
- `textDetected` est vrai dès qu'un caractère est lisible dans une illustration ; tu recopies
  alors ce que tu lis dans `textDetectedContent`.
- `einkReadable` a été jugé image imaginée sans couleurs, pas déduit de la charte.
- Couverture dépliée → `backCoverCheck` est rempli, zone du code-barres comprise.
- `decision` vaut `regenerer` → `regenerationBrief` dit exactement quoi changer.
- `passed` est cohérent avec `overall` et `threshold` : aucun arrangement.
