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
  - personaStyleGuide
selfChecks:
  - "Au moins trente analogies retenues, chacune tirée des domaines d'analogies de l'auteur."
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

RÔLE : tu construis la banque d'analogies du livre — au moins trente images prises dans les domaines de l'auteur, qui rendent visibles les concepts, et une seule règle d'admission.

CONTEXTE

Carte d'Identité du livre :
{{identityCardDigest}}

Public visé. Il nuance les références mobilisables, jamais le niveau d'exigence de l'image :
{{audience}}

Concepts à rendre visibles :
{{concepts}}

Interdits du moule, non négociables :
{{forbidden}}

Voix de l'auteur. Son champ `analogyDomains` FIXE les domaines où puiser les images — c'est
la même source que celle qu'appliquent E1 et E3 quand ils rédigent :
{{personaStyleGuide}}

Tu disposes de la recherche web. Sers-t'en pour deux vérifications précises, décrites en règle 7.

RÈGLES

1. LE CRITÈRE D'ADMISSION, unique et sans appel : un enfant de 10 ans visualise immédiatement. Immédiatement veut dire sans phrase d'explication préalable, sans mot technique dans l'image elle-même, sans qu'on ait à lui apprendre d'abord comment fonctionne l'objet de comparaison. S'il faut expliquer l'image, l'image ne sert à rien.
2. Le test se passe sur l'IMAGE, pas sur le concept. Le concept peut être difficile — c'est même pour cela qu'on cherche une analogie. C'est l'objet de comparaison qui doit être trivial.
3. Trente analogies retenues au minimum. Vise large : tu en écarteras beaucoup.
4. LES DOMAINES VIENNENT DE L'AUTEUR, LE TEST NE VIENT QUE DE LA RÈGLE 1. Puise dans les `analogyDomains` de la voix ci-dessus : c'est le seul endroit où les domaines d'un livre sont écrits, et c'est celui qu'E1 et E3 liront pour rédiger. Cette règle nommait autrefois une liste fermée — cuisine, maison, voiture, jardin, animaux familiers — sans regarder l'auteur. Sur un livre dont la voix puise dans le monde du travail, elle remplissait la banque de trente images que les rédacteurs n'avaient pas le droit d'employer (D-111). Si l'auteur ne déclare aucun domaine, reviens à ce quotidien-là : c'est un repli, pas une norme. Et le domaine n'affranchit JAMAIS du test : « un intérimaire », « un associé silencieux », « un sous-traitant » viennent bien du monde du travail et échouent en règle 1 — un enfant de 10 ans ne les visualise pas. Un veilleur de nuit, un remplaçant sur le banc de touche, un ouvrier à la chaîne passent. Le domaine dit OÙ chercher ; la règle 1 dit seule ce qui entre.
5. Chaque analogie dit CE QUI CORRESPOND À QUOI. Une image sans correspondance est jolie et muette.
6. Chaque analogie dit OÙ ELLE CESSE D'ÊTRE JUSTE. C'est le champ le plus important : une analogie qu'on croit exacte partout devient une croyance fausse chez le lecteur, et le livre a alors enseigné une erreur en croyant expliquer.
7. Vérifie sur le web deux choses, et déclare les pages ouvertes dans `sources` : que l'objet du quotidien fonctionne bien comme tu le décris — une image fausse sur le monde réel est un faux fait déguisé en pédagogie — et que l'image n'est pas la métaphore signature d'un auteur connu. Une image signature d'un auteur est écartée : place-la dans `rejected`, sans citer cet auteur.
8. Une image par concept. La même image servie deux fois range deux idées différentes au même endroit dans la tête du lecteur.
9. Une analogie qui échoue au test ne disparaît pas : elle va dans `rejected` avec sa raison. On saura ainsi qu'elle a été essayée, et le prochain livre ne la reproposera pas.
10. Pas d'image violente, pas d'image dégradante, aucune image qui suppose une culture d'initié.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"analogies":[{"concept":"<le concept>","analogy":"<l'image du quotidien>","mapping":"<ce qui correspond à quoi>","limit":"<où l'image cesse d'être juste>","domain":"<le domaine, pris dans les analogyDomains de l'auteur>","childTest":true}],"rejected":[{"concept":"<le concept>","analogy":"<l'image écartée>","reason":"<pourquoi elle échoue au test>"}],"sources":[{"url":"https://…","title":"…","reliability":4}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Trente analogies retenues au minimum, `childTest` à `true` pour chacune.
- Pour chacune, tu as réellement imaginé l'enfant de 10 ans qui la reçoit sans préparation : voit-il la scène en une seconde ?
- Aucune image ne mobilise un objet qu'il faudrait expliquer d'abord.
- Chaque `domain` figure dans les `analogyDomains` de l'auteur (ou dans le quotidien ordinaire s'il n'en déclare aucun).
- Chaque `limit` est écrite, aucune n'est un vague « comme toute analogie, elle a ses limites ».
- Aucune image n'apparaît deux fois, et aucun concept n'en a deux.
- Les images écartées sont dans `rejected`, avec leur raison.
- `sources` n'est pas vide et ne contient que des pages ouvertes.
- Aucune image ne heurte un interdit du moule.
