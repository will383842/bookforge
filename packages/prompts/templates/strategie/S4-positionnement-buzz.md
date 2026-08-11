---
key: S4-positionnement-buzz
phase: strategie
model: opus
outputSchema: buzzPositioningSchema
variables:
  - bookTitle
  - identityCardDigest
  - audience
  - marketplace
  - runDate
selfChecks:
  - "La promesse tient en UNE phrase de 20 mots au plus, sans adverbe superlatif et sans promesse de résultat chiffrée."
  - "L'idée contre-intuitive est adossée à une opinion courante ATTESTÉE : au moins une citation avec son URL montre que le contraire est communément affirmé."
  - "Exactement trois idées répétables, chacune formulée comme une phrase qu'un lecteur peut redire de mémoire."
  - "Chaque écart annoncé face à un concurrent cite la page où ce concurrent a été observé."
  - "`sources` est non vide et chaque entrée est une URL http(s) réellement consultée."
minChars: 1500
# 8000 → 13000 le 2026-08-10, même mesure et même raison que S3 : compilé réel de 14 184
# caractères, dont 6 472 de carte d'identité ; le condensé en retire 3 610.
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

RÔLE : tu fixes les trois ingrédients dont on parle — la promesse, l'ennemi commun, l'idée contre-intuitive — en montrant ce qui est observé et ce qui est jugé.

CONTEXTE

Titre du livre :
{{bookTitle}}

Carte d'Identité du livre — ton cadre, tu ne t'en écartes pas :
{{identityCardDigest}}

Public visé : {{audience}}. Place de marché de référence : {{marketplace}}.
Date du relevé, à reporter dans chaque source : {{runDate}}.

Tu disposes de la recherche web. Elle sert ici à une chose précise : établir ce que le
public croit DÉJÀ, afin que l'idée centrale soit réellement à contre-courant et non
simplement présentée comme telle.

RÈGLES

1. La promesse tient en une phrase. Elle dit ce que le lecteur saura faire ou comprendre,
   pas ce qu'il « deviendra ». Aucune garantie, aucun chiffre de résultat.
2. L'ennemi commun est ce dont le livre libère le lecteur : une croyance, une habitude,
   un discours ambiant — jamais une personne réelle, jamais une entreprise nommée.
3. L'idée contre-intuitive n'est contre-intuitive que si l'on peut montrer que l'inverse
   est communément affirmé. Cite au moins une page où l'opinion courante est écrite noir
   sur blanc. Sans cette preuve, l'idée est un slogan : range-la dans `proposedClaims`.
4. Deux statuts, jamais mélangés. **ATTESTÉ** : ce qui est lisible sur une page consultée,
   avec son URL. **PROPOSÉ** : ton jugement d'éditeur, avec la base de ce jugement.
5. Les trois idées répétables sont des phrases complètes, tenant en une respiration, qu'un
   lecteur redit à un collègue sans les relire. Pas de titre de section déguisé.
6. La différenciation se démontre : pour chaque concurrent cité, dis ce qu'il fait, où tu
   l'as lu, et ce que ce livre fait à la place. « Plus clair » n'est pas une différence.
7. Si une vérification échoue, écris-le dans `notEvaluated`. Ne comble jamais un trou par
   une affirmation plausible.
8. Aucun superlatif non étayé, aucune projection de ventes, aucune mention de volume de
   recherche : ce chiffre n'est pas public.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"promise":"…","commonEnemy":{"name":"…","description":"…","attestedEvidence":[{"claim":"…","quote":"…","sourceUrl":"https://…"}]},"counterIntuitiveIdea":{"statement":"…","receivedWisdom":"…","attestedEvidence":[{"claim":"…","quote":"…","sourceUrl":"https://…"}]},"repeatableIdeas":["…","…","…"],"differentiation":[{"comparable":"…","whatTheyDo":"…","whatThisBookDoesInstead":"…","sourceUrl":"https://…"}],"proposedClaims":[{"claim":"…","basis":"…"}],"notEvaluated":["…"],"sources":[{"url":"https://…","title":"…","consultedOn":"AAAA-MM-JJ","quote":"…"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `promise` est une seule phrase, 20 mots au plus, sans garantie ni chiffre de résultat.
- `commonEnemy.name` ne désigne ni une personne réelle ni une marque.
- `counterIntuitiveIdea.receivedWisdom` est appuyé par au moins une citation et son URL.
- `repeatableIdeas` compte exactement trois phrases, chacune redisable de mémoire.
- Chaque entrée de `differentiation` porte l'URL de la page où le concurrent a été observé.
- Tout ce qui n'est pas lisible sur une page citée se trouve dans `proposedClaims`.
- `sources` est non vide et couvre toutes les URL citées ailleurs dans la réponse.
- Le JSON est valide, sans clé supplémentaire.
