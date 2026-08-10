---
key: R5-banque-analogies
phase: recherche
model: sonnet
outputSchema: analogyBankSchema
variables:
  - identityCardDigest
  - audience
  - concepts
  - forbidden
selfChecks:
  - "Au moins trente analogies retenues, chacune tirée du quotidien ordinaire."
  - "Chacune passe le test un enfant de 10 ans visualise immédiatement, sans explication préalable."
  - "Chacune dit où elle cesse d'être juste."
  - "Aucune image ne sert deux concepts différents."
  - "Les analogies écartées figurent dans rejected avec leur raison, elles ne sont pas effacées."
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
maxChars: 24000
---

RÔLE : tu construis la banque d'analogies du livre — au moins trente images du quotidien qui rendent visibles les concepts, et une seule règle d'admission.

CONTEXTE

Carte d'Identité du livre :
{{identityCardDigest}}

Public visé. Il fixe le quotidien mobilisable, jamais le niveau d'exigence de l'image :
{{audience}}

Concepts à rendre visibles :
{{concepts}}

Interdits du moule, non négociables :
{{forbidden}}

Tu disposes de la recherche web. Sers-t'en pour deux vérifications précises, décrites en règle 7.

RÈGLES

1. LE CRITÈRE D'ADMISSION, unique et sans appel : un enfant de 10 ans visualise immédiatement. Immédiatement veut dire sans phrase d'explication préalable, sans mot technique dans l'image elle-même, sans qu'on ait à lui apprendre d'abord comment fonctionne l'objet de comparaison. S'il faut expliquer l'image, l'image ne sert à rien.
2. Le test se passe sur l'IMAGE, pas sur le concept. Le concept peut être difficile — c'est même pour cela qu'on cherche une analogie. C'est l'objet de comparaison qui doit être trivial.
3. Trente analogies retenues au minimum. Vise large : tu en écarteras beaucoup.
4. Le quotidien ordinaire : cuisine, maison, voiture, école, jardin, courses, sport, météo, corps humain, animaux familiers. Une analogie tirée de la finance de marché ou de la théorie des jeux échoue au test par construction, quel que soit le public du livre.
5. Chaque analogie dit CE QUI CORRESPOND À QUOI. Une image sans correspondance est jolie et muette.
6. Chaque analogie dit OÙ ELLE CESSE D'ÊTRE JUSTE. C'est le champ le plus important : une analogie qu'on croit exacte partout devient une croyance fausse chez le lecteur, et le livre a alors enseigné une erreur en croyant expliquer.
7. Vérifie sur le web deux choses, et déclare les pages ouvertes dans `sources` : que l'objet du quotidien fonctionne bien comme tu le décris — une image fausse sur le monde réel est un faux fait déguisé en pédagogie — et que l'image n'est pas la métaphore signature d'un auteur connu, auquel cas elle se cite au lieu d'être reprise.
8. Une image par concept. La même image servie deux fois range deux idées différentes au même endroit dans la tête du lecteur.
9. Une analogie qui échoue au test ne disparaît pas : elle va dans `rejected` avec sa raison. On saura ainsi qu'elle a été essayée, et le prochain livre ne la reproposera pas.
10. Pas d'image violente, pas d'image dégradante, aucune image qui suppose une culture d'initié.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"analogies":[{"concept":"<le concept>","analogy":"<l'image du quotidien>","mapping":"<ce qui correspond à quoi>","limit":"<où l'image cesse d'être juste>","domain":"<cuisine, voiture, jardin…>","childTest":true}],"rejected":[{"concept":"<le concept>","analogy":"<l'image écartée>","reason":"<pourquoi elle échoue au test>"}],"sources":[{"url":"https://…","title":"…","reliability":4}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Trente analogies retenues au minimum, `childTest` à `true` pour chacune.
- Pour chacune, tu as réellement imaginé l'enfant de 10 ans qui la reçoit sans préparation : voit-il la scène en une seconde ?
- Aucune image ne mobilise un objet qu'il faudrait expliquer d'abord.
- Chaque `limit` est écrite, aucune n'est un vague « comme toute analogie, elle a ses limites ».
- Aucune image n'apparaît deux fois, et aucun concept n'en a deux.
- Les images écartées sont dans `rejected`, avec leur raison.
- `sources` n'est pas vide et ne contient que des pages ouvertes.
- Aucune image ne heurte un interdit du moule.
