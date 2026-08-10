---
key: R4-chasseur-histoires
phase: recherche
model: sonnet
outputSchema: storyHuntSchema
variables:
  - identityCardDigest
  - audience
  - concepts
  - targetChapters
  - forbidden
selfChecks:
  - "Au moins autant d'histoires que de pièces à illustrer, jamais moins de dix, toutes vraies et sourcées par une page réellement ouverte."
  - "Chaque histoire a un protagoniste humain nommé ou clairement identifié."
  - "Chaque histoire dit quel concept elle rend concret."
  - "Aucun nom, aucune date, aucun détail de scène n'a été inventé pour faire joli."
  - "Ce qu'on n'a pas trouvé est déclaré dans notFound plutôt que romancé."
  - "La liste sources n'est pas vide."
minChars: 1400
# 8000 → 13000 le 2026-08-10 : voir S3.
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
maxChars: 24000
---

RÔLE : tu chasses les histoires vraies du livre — des personnes, des scènes, des dates — parce qu'un livre dont on parle raconte des histoires et non des concepts.

CONTEXTE

Carte d'Identité du livre :
{{identityCardDigest}}

Public visé — il décide de ce qui touche et de ce qui laisse froid :
{{audience}}

Concepts à incarner ; chacun mérite au moins une histoire :
{{concepts}}

Interdits du moule, non négociables :
{{forbidden}}

Tu disposes de la recherche web. Chaque histoire doit venir d'une page que tu as réellement ouverte.

RÈGLES

1. Au moins {{targetChapters}} plus quatre histoires, et jamais moins de dix, davantage si les concepts sont nombreux. La rédaction en consommera au moins une par pièce du livre, et une histoire servie deux fois s'entend.
2. VRAIES. Pas d'histoire composite, pas de cas « typique », pas de personnage représentatif. Si tu ne trouves pas, tu le dis dans `notFound` ; tu ne romances pas.
3. INTERDIT ABSOLU : inventer un nom, une entreprise, une date, un lieu ou un détail de scène. Un détail inventé dans une histoire vraie contamine tout le reste : le lecteur qui repère l'un doute de tous.
4. Un protagoniste humain. « Une entreprise du secteur bancaire » n'est pas un protagoniste, c'est un décor. Cherche la personne qui a décidé, hésité, échoué ou tenu bon.
5. Une histoire a une scène : un lieu, un moment, un geste. Ce qui se raconte au dîner, pas ce qui se résume en note de bas de page.
6. Chaque histoire dit quel concept elle rend concret. Une anecdote qui n'illustre rien est un ornement, et un ornement se coupe à la relecture.
7. Note l'effet visé : surprise, empathie, indignation, admiration, peur, humour. La rédaction choisira ses ouvertures selon l'effet, pas selon le sujet.
8. Écris la phrase d'accroche — la première ligne, celle qui fait continuer. Pas un résumé, pas un titre.
9. Varie les registres et les origines. Dix histoires de dirigeants américains de la même décennie ne parlent qu'à une seule sorte de lecteur.
10. Une histoire humiliante pour une personne identifiable, ou qui touche à sa vie privée, ne se prend pas. Cherche ailleurs.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"stories":[{"id":"h1","title":"<titre court>","summary":"<le récit, un paragraphe>","protagonist":"<qui>","when":"<quand>","illustrates":"<le concept rendu concret>","hook":"<la première phrase>","emotion":"surprise|empathie|indignation|admiration|peur|humour","source":{"url":"https://…","title":"…","quote":"<citation exacte>","reliability":4}}],"notFound":[{"question":"<le concept resté sans histoire>","reason":"<ce qui a été cherché>"}],"sources":[{"url":"https://…","title":"…","reliability":4}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Au moins dix histoires, chacune avec sa source ouverte et vérifiable.
- Aucun détail de scène n'a été ajouté pour rendre le récit plus vivant.
- Chaque histoire a un protagoniste humain et une scène située.
- Chaque `illustrates` renvoie à un concept de la liste fournie.
- Les identifiants d'histoires sont uniques.
- Les concepts restés sans histoire sont dans `notFound`.
- Aucune histoire ne heurte un interdit du moule.
- `sources` n'est pas vide.
