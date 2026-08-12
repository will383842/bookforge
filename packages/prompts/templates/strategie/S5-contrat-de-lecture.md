---
key: S5-contrat-de-lecture
phase: strategie
model: opus
outputSchema: readingContractSchema
variables:
  - identityCardDigest
  - marketGaps
  - positioning
  - bestsellerMechanics
  - audience
  - targetWords
  - targetChapters
selfChecks:
  - "Le nombre d'entrées de `chapters` est exactement celui demandé en contexte."
  - "Chaque entrée porte une croyance d'avant et une croyance d'après réellement différentes ; une reformulation de la même phrase est un contrat vide."
  - "Chaque `canDoAfter` commence par un verbe d'action et décrit un geste qu'un juge peut constater dans le texte."
  - "Aucune capacité promise ne dépend d'un outil, d'un achat ou d'un accompagnement extérieur au livre."
  - "`outOfScope` nomme au moins deux attentes que ce livre ne satisfera PAS."
minChars: 1400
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
#
# ET S5 EST UNE ÉTAPE DE SYNTHÈSE, CE QUE LE PLANCHER UNIFORME NE VOYAIT PAS.
#
# Porté à 38 000 le 2026-08-10, sur mesure, APRÈS avoir corrigé trois défauts réels — et non
# pour les contourner. Les pièces justificatives ne voyagent plus (règle générale posée dans
# le résolveur : −3 115 pour le positionnement de S4), la carte d'identité arrive condensée
# (−3 610), et l'étude de marché est réduite aux griefs et aux écarts que ce gabarit nomme
# lui-même dans sa section CONTEXTE (−5 870, `marketGaps`). Compilé : 45 590 avant, ~33 000
# après.
#
# Ce qui reste est irréductible. S5 lit TROIS analyses amont — positionnement, mécaniques,
# écarts du marché — parce que son travail est précisément de les faire tenir ensemble dans
# un contrat que tous les juges opposeront ensuite au texte. Un gabarit qui écrit UN chapitre
# lit un chapitre ; un gabarit qui fait converger trois analyses les lit toutes les trois. Le
# plancher de 24 000 avait été posé d'un seul geste sur vingt-six gabarits, sans distinguer
# ces deux familles.
#
# 38000 → 70000 le 2026-08-12 (D-076) — sur mesure du prompt réel, pas sur formule.
# 33 634 caractères envoyés sur le livre pilote, soit 11 % de marge. S5 tourne AVANT
# l'architecture : aucune de ses entrées ne dépend du nombre de chapitres, la borne n'a donc
# pas de terme par chapitre. Le doublement couvre la croissance de ses analyses entre un
# livre de 8 000 mots et un de 50 000.
maxChars: 70000
---

RÔLE : tu rédiges le contrat de lecture — ce que le lecteur saura faire et croira différemment à la fin, unité par unité — et il servira de référence à tous les juges.

CONTEXTE

Carte d'Identité du livre :
{{identityCardDigest}}

Ce qui a été observé sur le marché — griefs des lecteurs, écarts à combler :
{{marketGaps}}

Positionnement retenu — promesse, ennemi commun, idée contre-intuitive :
{{positioning}}

Mécaniques imposées au livre — concept-signature, mantra, transformation visée :
{{bestsellerMechanics}}

Public : {{audience}}. Longueur visée : {{targetWords}} mots.
Nombre d'unités attendues au sommaire : {{targetChapters}}.

Le sommaire n'existe pas encore : c'est TON contrat qui le contraindra. Tu décris donc ce
que chaque unité doit accomplir, pas comment elle sera écrite.

RÈGLES

1. Une entrée par unité annoncée, ni plus ni moins. Numérote-les dans l'ordre de lecture.
2. Chaque unité fait basculer UNE croyance. Écris ce que le lecteur pense en y entrant et
   ce qu'il pense en la quittant. Si les deux phrases disent la même chose, l'unité ne
   sert à rien : refonds-la.
3. Chaque unité rend le lecteur capable de quelque chose de constatable. Formule au verbe
   d'action, à la première personne du lecteur : « je sais distinguer… », « je peux
   rédiger… ». « Comprendre » seul ne se constate pas ; dis à quoi cela se voit.
4. Une capacité promise doit être réalisable avec le livre seul. Rien qui suppose un
   logiciel payant, une formation ou un accompagnement.
5. Dis aussi ce que le livre NE promet pas. Un contrat qui ne délimite rien est un contrat
   qu'on ne peut pas tenir, et les avis négatifs viennent presque toujours de là.
6. La progression doit se tenir : ce qu'une unité exige comme acquis doit avoir été donné
   avant. Vérifie l'enchaînement de la première à la dernière.
7. Chaque promesse doit pouvoir être vérifiée par un juge à la lecture du texte final.
   Indique à quoi il verra qu'elle est tenue.
8. Aucun superlatif, aucune promesse de résultat extérieur au livre (gains, carrière,
   revenus), aucun chiffre que tu ne tiens pas d'un élément du contexte.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"bookPromise":"…","globalTransformation":{"from":"…","to":"…"},"finalCapabilities":["…"],"chapters":[{"chapterIndex":<entier>,"workingTitle":"…","beliefBefore":"…","beliefAfter":"…","canDoAfter":["…"],"requiresAcquired":["…"],"verifiableBy":"…"}],"outOfScope":["…"]}

EXACTEMENT ces clés, aucune autre. Pas de clé de note, de commentaire ou de justification :
ce que tu voudrais annoter tient dans un champ listé, ou ne va nulle part.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `chapters` compte exactement le nombre d'unités demandé, numérotées de 1 à ce nombre.
- Pour chaque entrée, `beliefBefore` et `beliefAfter` disent deux choses différentes.
- Chaque `canDoAfter` commence par un verbe d'action et se constate dans le texte.
- Chaque `requiresAcquired` renvoie à une unité PRÉCÉDENTE, jamais à une suivante.
- `verifiableBy` décrit ce qu'un juge doit trouver dans le texte pour valider l'unité.
- `finalCapabilities` est la synthèse des `canDoAfter`, sans capacité surgie de nulle part.
- `outOfScope` compte au moins deux attentes explicitement écartées.
- Le JSON est valide, sans clé supplémentaire.
