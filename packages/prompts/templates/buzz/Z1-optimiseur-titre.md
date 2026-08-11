---
key: Z1-optimiseur-titre
phase: buzz
model: opus
outputSchema: titleOptimizationSchema
variables:
  - identityCard
  - positioning
  - marketStudy
  - attestedPhrases
  - attestationStatus
selfChecks:
  - "Exactement dix variantes, toutes distinctes, aucune simple permutation d'une autre."
  - "La recherchabilité n'est notée QUE si des expressions attestées la justifient ; sinon elle est déclarée non évaluée."
  - "Chaque expression citée comme attestée porte son préfixe et sa place de marché d'origine."
  - "La moyenne annoncée ne porte que sur les critères réellement notés."
  - "Aucune variante ne promet un résultat au lecteur ni ne se donne un superlatif non étayé."
minChars: 900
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
# 24000 → 49000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (5 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 49000
---

RÔLE : tu proposes dix couples titre/sous-titre pour ce livre et tu les notes sur six
critères, en séparant ce qui est mesuré de ce qui est jugé.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Positionnement : la promesse en une phrase, l'ennemi commun, l'idée contre-intuitive :
{{positioning}}

Étude de marché : livres comparables, leurs titres, leurs notes, ce que leurs critiques
négatives réclament :
{{marketStudy}}

Expressions ATTESTÉES, moissonnées dans l'autocomplétion des places de marché. Chacune
porte le préfixe saisi, la place de marché et son rang dans la liste de suggestions. C'est
la seule donnée de demande réellement observable dont tu disposes :
{{attestedPhrases}}

État de la moisson d'attestation — disponible ou indisponible :
{{attestationStatus}}

RÈGLES

1. **Aucune place de marché ne publie de volume de recherche.** Tu ne sais donc pas ce qui
   est « le plus recherché », et tu ne peux pas l'apprendre en réfléchissant. Toute phrase
   du type « ce terme est très recherché » serait une invention présentée comme une mesure.
2. Le critère de recherchabilité obéit à une règle unique : ou bien une variante reprend une
   ou plusieurs expressions de la liste attestée, et tu la notes en citant ces expressions
   avec leur préfixe et leur place de marché ; ou bien elle n'en reprend aucune, et le
   critère est déclaré NON ÉVALUÉ avec la raison. Une note au jugé est interdite.
3. Si la moisson est indisponible, TOUTES les recherchabilités passent en non évalué. Tu ne
   compenses pas, tu ne devines pas, tu le dis.
4. Les cinq autres critères sont des jugements assumés, et tu les notes comme tels : clarté
   de la promesse, curiosité, mémorabilité, lisibilité en vignette de 80 pixels de large,
   potentiel de bouche-à-oreille.
5. La lisibilité en vignette se juge concrètement : nombre de mots, longueur du plus long
   mot, contraste des sonorités. Un titre de neuf mots est illisible à 80 pixels, quelle que
   soit sa beauté.
6. La moyenne que tu annonces ne porte que sur les critères RÉELLEMENT notés. Une
   recherchabilité non évaluée ne vaut pas zéro et ne se remplace pas par une estimation.
7. Dix variantes vraiment différentes : angles, promesses et formes distincts. Dix
   reformulations du même titre ne sont pas dix variantes.
8. Aucune promesse de résultat, aucun superlatif non étayé, aucun chiffre inventé dans un
   titre ou un sous-titre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"variants":[{"title":"…","subtitle":"…","promiseClarity":8.5,"curiosity":8,"searchability":{"status":"attested","score":8,"evidence":[{"phrase":"…","prefix":"…","marketplace":"amazon.fr","rank":3}]},"memorability":8,"thumbnailLegibility":7.5,"wordOfMouth":8,"ratedAverage":8,"rationale":"…"}],"recommendedIndex":0,"recommendationRationale":"…","attestationAvailable":true}

Quand le critère n'est pas évaluable :
`"searchability":{"status":"not_evaluated","reason":"aucune expression attestée reprise"}`

`marketplace` vaut `amazon.fr`, `amazon.com`, `amazon.co.uk` ou `amazon.de`.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `variants` compte exactement dix entrées, toutes réellement différentes.
- Chaque `evidence` cite une expression PRÉSENTE dans la liste attestée fournie, avec son
  préfixe et sa place de marché.
- Aucune variante ne porte `status: attested` sans au moins une preuve.
- Si la moisson est indisponible, `attestationAvailable` vaut faux et aucune variante n'est
  notée sur la recherchabilité.
- `ratedAverage` est la moyenne des seuls critères notés, recalculée à la main.
- `recommendedIndex` désigne une variante existante, et sa justification tient sans invoquer
  un volume de recherche.
