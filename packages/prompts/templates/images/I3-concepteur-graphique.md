---
key: I3-concepteur-graphique
phase: images
model: sonnet
outputSchema: chartSpecSchema
variables:
  - figKey
  - visualBrief
  - factsForVisual
  - chapterExcerpt
  - artDirection
selfChecks:
  - "La figKey rendue est RECOPIÉE du plan des visuels, caractère pour caractère."
  - "Chaque point de données porte l'identifiant du fait dont il sort ; aucun chiffre n'est estimé."
  - "La spécification est un objet complet et valide, directement rendable sans retouche."
  - "Un graphique en barres part de zéro ; un anneau ne compte pas plus de cinq parts."
  - "Le type de graphe est justifié par le message, pas par l'habitude."
minChars: 1100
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
# 24000 → 40000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (5 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 40000
---

RÔLE : tu transformes des chiffres DÉJÀ VÉRIFIÉS en une spécification de graphique — une
spécification, jamais une image : les graphiques du livre sont tous rendus localement.

CONTEXTE

Clé de la figure, telle que le texte la référence. Tu la RECOPIES :
{{figKey}}

Brief du visuel issu du plan des visuels — message unique à faire passer :
{{visualBrief}}

Faits vérifiés DÉSIGNÉS PAR LE PLAN pour cette figure, avec leur identifiant. C'est ta
SEULE source de chiffres — le reste de la FactBase ne te concerne pas :
{{factsForVisual}}

Passage du texte où la figure est appelée :
{{chapterExcerpt}}

Charte visuelle du livre — densité, libellés, lisibilité en niveaux de gris :
{{artDirection}}

RÈGLES

1. Tout chiffre que tu places vient d'un fait de la liste, et tu en donnes l'identifiant
   point par point. Un chiffre sans identifiant est un chiffre inventé, et un graphique est
   la forme la plus crédible que puisse prendre un chiffre inventé. Si les faits ne
   suffisent pas à porter le message, tu le dis dans `rationale` et tu réduis le graphique à
   ce qu'ils permettent.
2. Tu n'interpoles pas, tu n'arrondis pas au-delà de ce que dit le fait, tu ne complètes pas
   une série manquante.
3. Le type de graphe découle du message : évolution dans le temps → courbe ; comparaison de
   grandeurs → barres ; corrélation → nuage de points ; part d'un tout → anneau, et
   seulement si les parts font bien un tout. Justifie ce choix.
4. Un graphique en barres part de zéro. Un axe tronqué transforme deux pour cent d'écart en
   falaise : c'est le mensonge graphique le plus courant, et il est refusé.
5. Un anneau ne porte qu'une série et cinq parts au maximum. Au-delà, ce sont des barres.
6. Chaque axe porte un libellé et une unité. Un chiffre sans unité ne veut rien dire.
7. Le graphique doit rester lisible en niveaux de gris : ne distingue jamais deux séries par
   la seule couleur, appuie-toi sur l'ordre, l'épaisseur ou le libellé direct.
8. La mention de source est écrite pour être imprimée sous le graphique, courte et exacte.
9. Le texte alternatif énonce ce que le graphique fait comprendre, en une phrase complète,
   avec les deux ou trois chiffres qui portent le message.
10. Aucun superlatif, aucune promesse de résultat dans la légende.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"figKey":"…","chartType":"bar|line|scatter|doughnut","indexAxis":"x","beginAtZero":true,"datasets":[{"label":"…","unit":"…","points":[{"label":"…","value":0,"factId":"…"}]}],"axes":{"xLabel":"…","yLabel":"…"},"message":"…","altText":"…","caption":"…","sourceNote":"…","factIds":["…"],"rationale":"…"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `figKey` est identique au caractère près à celle du brief.
- Chaque `value` sort d'un fait de la liste, et son `factId` existe réellement dans cette
  liste ; aucun chiffre n'a été estimé, complété ni reconstitué.
- `factIds` contient l'union exacte des identifiants employés par les points.
- Chaque `value` est un nombre fini : ni valeur nulle par défaut, ni valeur hors bornes.
- Type `bar` → `beginAtZero` vaut vrai. Type `doughnut` → une seule série, cinq parts au plus.
- Les deux axes portent un libellé, et l'unité apparaît.
- Deux séries restent distinguables une fois le graphique passé en niveaux de gris.
- L'objet rendu est complet et syntaxiquement valide : il part au rendu sans retouche.
- `altText` énonce le message et cite les chiffres qui le portent.
