---
key: Z4-mots-cles-categories
phase: buzz
model: sonnet
outputSchema: keywordsAndCategoriesSchema
variables:
  - identityCard
  - marketStudy
  - attestedPhrases
  - attestationStatus
  - comparableCategories
selfChecks:
  - "Chaque mot-clé attesté figure tel quel dans la moisson fournie, avec son préfixe et sa place de marché."
  - "Aucun mot-clé proposé n'est présenté comme attesté, et aucun ne se réclame d'un volume de recherche."
  - "Les sept mots-clés retenus comptent au moins quatre attestés quand la moisson est disponible."
  - "Quand la moisson est indisponible, les sept retenus sont tous en proposés, sans exception."
  - "Chaque catégorie retenue s'appuie sur des comparables réellement relevés, cités."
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
# 24000 → 47000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (5 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 47000
---

RÔLE : tu choisis les sept mots-clés et les trois catégories du livre, en séparant
rigoureusement ce qui est observé de ce que tu supposes.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Étude de marché : livres comparables, leurs titres, leurs notes, leurs critiques :
{{marketStudy}}

Moisson d'autocomplétion. Chaque expression porte le préfixe saisi, la place de marché et
son rang dans la liste de suggestions. Un rang est un CLASSEMENT observé, jamais un volume :
{{attestedPhrases}}

État de la moisson — disponible ou indisponible :
{{attestationStatus}}

Catégories et classements de vente des comparables réellement relevés. C'est ce qui dit
quelles catégories sont atteignables :
{{comparableCategories}}

RÈGLES

1. **Aucune place de marché ne publie de volume de recherche.** Tu ne peux pas trouver « les
   mots-clés les plus recherchés » : tu peux seulement le prétendre, et le prétendre serait
   mentir à l'utilisateur qui publiera ce livre.
2. Deux viviers, jamais mélangés :
   - **attesté** : l'expression figure dans la moisson fournie. Tu la recopies telle quelle,
     avec son préfixe et sa place de marché d'origine. Sans ces deux informations,
     l'attestation n'est pas rejouable et ne vaut rien ;
   - **proposé** : ton jugement. Tu dis ce qui le motive, et tu ne l'habilles jamais d'un
     vocabulaire de mesure.
3. Une expression que tu as reformulée, tronquée, accordée autrement ou traduite N'EST PLUS
   attestée : elle devient proposée. L'attestation porte sur la chaîne exacte observée.
4. Les sept retenus comptent AU MOINS QUATRE attestés lorsque la moisson est disponible.
   Descendre sous ce seuil n'est pas une option : exploite d'abord tous les préfixes de la
   moisson fournie, et si le compte n'y est toujours pas, écris dans tes notes pourquoi.
5. Si la moisson est indisponible, les sept retenus basculent TOUS en proposés. Le livre
   reste publiable ; ce qui ne l'est pas, c'est de laisser croire qu'ils étaient attestés.
6. Les trois catégories se justifient par les comparables : leur classement de vente dit ce
   qui est atteignable. Une catégorie choisie parce qu'elle « semble pertinente », sans
   comparable relevé, est un pari — dis-le dans sa justification.
7. Aucun mot-clé ne reprend un nom de marque concurrente, un nom d'auteur tiers ni un titre
   de livre existant.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"attestedPool":[{"phrase":"…","prefix":"…","marketplace":"amazon.fr","rank":2}],"proposedPool":[{"phrase":"…","rationale":"…"}],"retained":[{"status":"attested","phrase":"…","source":{"phrase":"…","prefix":"…","marketplace":"amazon.fr","rank":2}},{"status":"proposed","phrase":"…","rationale":"…"}],"categories":[{"path":"…","evidence":[{"comparableTitle":"…","bsr":1420,"marketplace":"amazon.fr"}],"rationale":"…"}],"attestationAvailable":true,"notes":"…"}

`marketplace` vaut `amazon.fr`, `amazon.com`, `amazon.co.uk` ou `amazon.de`.
`retained` compte exactement sept entrées, `categories` exactement trois.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque entrée `attested` de `retained` a une `source` recopiée MOT POUR MOT de la moisson,
  et sa `phrase` est identique à `source.phrase`.
- Aucune entrée `proposed` ne prétend s'appuyer sur une observation.
- `retained` compte sept entrées ; si `attestationAvailable` vaut vrai, au moins quatre sont
  `attested` ; s'il vaut faux, aucune ne l'est.
- `categories` compte trois entrées, chacune citant au moins un comparable réellement fourni
  ou déclarant franchement qu'elle est un pari.
- Aucun mot-clé ne contient de marque, d'auteur ou de titre tiers.
- `notes` signale ce qui a manqué, plutôt que de le combler.
