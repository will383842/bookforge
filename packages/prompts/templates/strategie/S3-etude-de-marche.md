---
key: S3-etude-de-marche
phase: strategie
model: opus
outputSchema: marketStudySchema
variables:
  - bookTitle
  - identityCardDigest
  - marketplace
  - audience
  - comparableCount
  - runDate
selfChecks:
  - "Chaque comparable porte une URL de fiche produit consultée, et cette URL figure aussi dans `sources`."
  - "Aucun chiffre (note, nombre d'avis, classement) n'est écrit sans avoir été LU sur la page citée ; un chiffre non lu vaut null."
  - "Les griefs des avis négatifs sont appuyés par une citation courte et son URL ; les griefs déduits sans citation sont classés en `proposedOpportunities`."
  - "`sources` est non vide et chaque entrée est une URL http(s) réellement consultée."
  - "Aucune estimation de volume de recherche n'apparaît nulle part : Amazon n'en publie pas."
minChars: 1600
# 8000 → 13000 le 2026-08-10, sur MESURE.
#
# Compilé réel du premier livre écrit en mode réel : 14 513 caractères, dont 6 472 pour la
# seule carte d'identité produite par Opus — trois fois celle de la fixture de
# démonstration sur laquelle cette borne avait été calibrée. Le condensé (`identityCardDigest`,
# sans les dangers ni le ton attendu, hors-sujet ici) en retire 3 610 : reste ~10 900.
#
# La borne est une heuristique de QUALITÉ — « risque de dilution des consignes » — pas une
# limite technique. Ce qui a été corrigé AVANT d'y toucher : le hors-sujet envoyé au
# gabarit. On ne déplace un seuil qu'après avoir retiré ce qui n'avait rien à y faire.
# La borne unique pour cinquante-sept gabarits reste la dette DT-19.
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

RÔLE : tu relèves sur la place de marché ce que font réellement les livres concurrents, et tu sépares ce que tu as lu de ce que tu en déduis.

CONTEXTE

Titre du livre à positionner :
{{bookTitle}}

Carte d'Identité du livre — elle définit le rayon où chercher :
{{identityCardDigest}}

Place de marché à interroger : {{marketplace}}. Public visé : {{audience}}.
Nombre de comparables attendus : {{comparableCount}}.
Date du relevé, à reporter dans chaque observation : {{runDate}}.

Tu disposes de la recherche web. Elle n'est pas facultative : tout ce que tu classes en
observé doit venir d'une page que tu as ouverte.

RÈGLES

1. Deux statuts, jamais mélangés. **ATTESTÉ** : ce qui est lisible sur une page que tu as
   consultée, avec son URL. **PROPOSÉ** : ton jugement d'éditeur. Un jugement rangé parmi
   les observations est une faute grave — c'est une opinion déguisée en étude.
2. Un chiffre que tu n'as pas lu vaut `null`. Note moyenne, nombre d'avis, classement,
   catégories : soit tu l'as vu sur la fiche, soit tu écris `null`. N'estime jamais.
3. Amazon ne publie AUCUN volume de recherche. Tu n'écris donc nulle part qu'un terme est
   « très recherché » ou « peu recherché ». Les seules données de demande observables sont
   l'autocomplétion et le classement des comparables ; le reste est du jugement.
4. Les avis de 1 à 3 étoiles sont le cœur du travail : ce que les lecteurs reprochent aux
   concurrents est la liste de ce que ce livre doit réussir. Regroupe-les par grief, cite
   un extrait court par grief, et donne l'URL de l'avis ou de la fiche.
5. Un grief sans citation lisible ne devient pas une observation : range-le dans les
   opportunités proposées, avec la base de ton raisonnement.
6. Les catégories relevées sur les comparables disent ce qui est réellement atteignable.
   Rapporte-les telles qu'affichées, sans les traduire ni les simplifier.
7. Si la recherche échoue ou qu'une page est inaccessible, dis-le dans `notEvaluated`
   plutôt que de combler le vide. Un trou signalé vaut mieux qu'un chiffre inventé.
8. Aucun superlatif, aucune promesse de résultat, aucune projection de ventes.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"attestedComparables":[{"title":"…","author":"…","asin":"…","marketplace":"…","averageRating":<nombre ou null>,"reviewCount":<entier ou null>,"bestSellerRank":<entier ou null>,"categories":["…"],"observedOn":"AAAA-MM-JJ","sourceUrl":"https://…"}],"attestedComplaints":[{"theme":"…","quote":"…","sourceUrl":"https://…","targetedBook":"…"}],"proposedOpportunities":[{"opportunity":"…","basis":"…","confidence":"faible|moyenne|forte"}],"notEvaluated":["…"],"sources":[{"url":"https://…","title":"…","consultedOn":"AAAA-MM-JJ","quote":"…"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `attestedComparables` compte au moins autant d'entrées que demandé, ou `notEvaluated`
  explique pourquoi il en manque.
- Chaque `sourceUrl` commence par `http` et correspond à une page que tu as ouverte.
- Chaque valeur numérique a été lue sur la page citée ; toutes les autres valent `null`.
- Chaque entrée d'`attestedComplaints` porte une citation courte et son URL.
- `proposedOpportunities` ne contient QUE du jugement, et chaque entrée dit sur quoi il repose.
- `sources` est non vide et couvre toutes les URL citées ailleurs dans la réponse.
- Le mot « recherché » n'est employé nulle part pour qualifier un volume.
- Le JSON est valide, sans clé supplémentaire.
