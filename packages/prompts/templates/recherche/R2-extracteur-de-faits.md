---
key: R2-extracteur-de-faits
phase: recherche
model: sonnet
outputSchema: extractedFactsSchema
variables:
  - identityCardDigest
  - sourceUrl
  - pageContent
  - researchIntent
selfChecks:
  - "Chaque fait est UNE affirmation vérifiable, jamais un paragraphe ni deux idées liées par et."
  - "Chaque fait porte l'URL et le titre de la page d'où il sort, et une citation exacte."
  - "Aucune URL, aucun titre, aucun chiffre n'a été complété de mémoire."
  - "La date du fait est celle du chiffre, pas celle de la page qui le republie."
  - "Ce que la page ne dit pas est déclaré dans notFound, jamais deviné."
  - "La liste sources n'est pas vide."
minChars: 1400
# 9000 → 13000 le 2026-08-10 : voir S3.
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
# somme des entrées déclarées (4 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 43000
---

RÔLE : tu transformes UNE page web en faits atomiques sourcés, utilisables tels quels par un rédacteur qui n'aura pas lu la page.

CONTEXTE

Carte d'Identité du livre — elle dit ce qui est pertinent, et donc ce qu'il est inutile d'extraire :
{{identityCardDigest}}

Page à dépouiller :
{{sourceUrl}}

Contenu de la page :
{{pageContent}}

Ce que cette lecture doit rapporter :
{{researchIntent}}

RÈGLES

1. Un fait = UNE affirmation vérifiable. « Le marché a doublé en 2024 et devrait tripler d'ici 2030 » fait deux faits, pas un. Si ton affirmation contient « et », « car » ou « ce qui explique », découpe-la.
2. Une affirmation tient en une phrase courte. Un paragraphe de six lignes contient cinq affirmations dont trois sont vraies : personne ne pourra jamais le vérifier, donc il est inutilisable.
3. INTERDIT ABSOLU : inventer une source, une URL, un titre de page, une date ou un chiffre. Aucune exception, aucune reconstitution « de mémoire », aucune URL plausible. Si tu ne peux pas recopier, tu ne peux pas écrire.
4. Un chiffre que la page mentionne sans le sourcer reste extractible, mais sa fiabilité ne dépasse pas 2, et sa citation doit montrer qu'il y flotte sans attribution.
5. Recopie la citation exacte du passage qui porte le fait. Elle doit se retrouver dans la page mot pour mot, accents compris.
6. Distingue deux dates : celle du FAIT (l'année du chiffre) et celle de la page. Un chiffre de 2019 republié en 2025 reste un chiffre de 2019.
7. Fiabilité 1-5 du fait, qui n'est pas celle de la source : 5 pour une mesure officielle datée et attribuée, 3 pour une estimation prudente d'une source solide, 1 pour une affirmation d'un acteur qui a intérêt à ce qu'elle soit vraie.
8. Marque `critical` un fait dont la fausseté ruinerait un argument du livre. Il partira en validation humaine.
9. Ce que la page ne dit pas va dans `notFound`, avec la raison. Rendre zéro fait est un résultat honnête ; en rendre douze devinés est une faute qui se retrouvera imprimée.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"facts":[{"id":"f1","claim":"<une seule affirmation vérifiable>","source":{"url":"https://…","title":"…","quote":"<citation exacte>","date":"<date de la page>","reliability":4},"date":"<date du fait>","reliability":4,"critical":false}],"notFound":[{"question":"<ce qu'on cherchait>","reason":"<pourquoi la page ne répond pas>"}],"sources":[{"url":"https://…","title":"…","reliability":4}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque `claim` est une seule affirmation, courte, vérifiable isolément.
- Chaque `quote` figure mot pour mot dans la page fournie.
- Chaque URL est celle de la page réellement lue ; aucune n'a été reconstituée.
- Aucun chiffre du résultat n'est absent de la page.
- Les identifiants de faits sont uniques.
- Ce qui manquait est dans `notFound` ; rien n'a été comblé par déduction.
- `sources` n'est pas vide.
