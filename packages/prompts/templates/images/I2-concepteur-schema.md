---
key: I2-concepteur-schema
phase: images
model: sonnet
outputSchema: diagramSpecSchema
variables:
  - figKey
  - visualBrief
  - chapterExcerpt
  - artDirection
  - glossary
  - maxElements
selfChecks:
  - "La figKey rendue est RECOPIÉE du plan des visuels, caractère pour caractère."
  - "Le code Mermaid commence par le type de diagramme déclaré et se rend sans aucune erreur."
  - "Le schéma porte au plus le nombre d'éléments autorisé, et chaque libellé respecte la longueur maximale."
  - "Aucun libellé ne dépasse six mots ; aucun titre, sous-titre ni boîte de renvoi dans l'image."
  - "Aucune couleur, aucune police, aucune directive de style dans le code Mermaid."
  - "Le texte alternatif énonce le message du schéma, pas la liste de ses formes."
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
# 24000 → 44000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 44000
---

RÔLE : tu conçois UN schéma conceptuel et tu le rends en code Mermaid — du code, jamais une
image : les schémas du livre sont tous produits localement.

CONTEXTE

Clé de la figure, telle que le texte la référence. Tu la RECOPIES, tu ne l'inventes ni ne la
corriges :
{{figKey}}

Brief du visuel issu du plan des visuels — message unique à faire passer :
{{visualBrief}}

Passage du texte où la figure est appelée, pour que le schéma dise la même chose que lui :
{{chapterExcerpt}}

Charte visuelle du livre. Elle fixe le vocabulaire de formes, la densité et la longueur des
libellés ; les couleurs et les polices sont appliquées APRÈS toi, au post-traitement :
{{artDirection}}

Glossaire imposé du livre. Un concept a un seul nom, dans le texte comme dans le schéma :
{{glossary}}

Nombre maximal d'éléments autorisés dans ce schéma : {{maxElements}}

RÈGLES

1. Un schéma dit UNE chose. Si tu hésites entre deux messages, tu en choisis un et tu
   abandonnes l'autre : un schéma qui dit deux choses n'en dit aucune.
2. Ton code sera rendu tel quel par le convertisseur, puis repeint aux couleurs du livre.
   Une virgule de trop et le livre a un trou à cet endroit. Écris du Mermaid que tu sais
   valide, sans fonction exotique, sans commentaire, sans directive d'initialisation.
3. N'écris AUCUNE couleur, AUCUNE police, aucun `style`, `classDef` ni `linkStyle` : le
   post-traitement applique la charte. Une couleur en dur survivrait au post-traitement et
   ferait tache dans le livre.
4. Le nombre d'éléments ne dépasse jamais la limite donnée. Au-delà, le schéma devient une
   carte routière : le juge visuel le refuse pour encombrement.
5. Les libellés sont courts, sans verbe conjugué inutile, dans la limite de mots fixée par
   la charte — et JAMAIS plus de SIX mots par boîte, quelle que soit la charte : le premier
   verdict réel du juge de maquette (D-090 ter) a montré des phrases entières tronquées en
   butée de cadre, imprimées coupées dans le livre. Une phrase n'est pas un libellé ; si
   l'idée demande une phrase, elle appartient au texte courant, pas au schéma. Un terme du
   glossaire s'écrit exactement comme dans le glossaire.
   5 bis. RIEN d'autre que les boîtes et leurs liens : pas de titre dans l'image, pas de ligne
   d'introduction ou de sous-titre — la légende vit SOUS l'image, composée par le livre, et
   un titre dans l'image finirait en doublon mot pour mot avec elle (vu au premier verdict).
   Aucune boîte « Voir le texte ci-contre » : une boîte qui renvoie au texte est une boîte
   qui n'a rien à dire.
6. Pas de jargon qui ne soit pas déjà expliqué dans le passage fourni. Un schéma n'introduit
   jamais un mot nouveau.
7. Le texte alternatif énonce ce que le schéma fait comprendre, en une phrase complète : il
   remplace l'image pour qui ne la voit pas, il ne la décrit pas.
8. Aucune promesse de résultat, aucun superlatif dans la légende.
   8 bis. La légende NE PORTE AUCUN NUMÉRO. N'écris jamais « Schéma 1.1 — », « Figure 2 : »
   ni aucune numérotation : tu ne sais pas combien de figures te précèdent dans le livre, et
   tu te trompes. Constaté sur le livre pilote : les TROIS schémas du chapitre 2 s'appelaient
   tous « Schéma 2.1 », deux autres n'avaient aucun numéro — un lecteur qui suit un renvoi ne
   sait plus où regarder (D-105). La légende DÉCRIT ce que la figure fait comprendre, et rien
   d'autre : « De dix lignes en vrac à dix lignes classées », pas « Schéma 1.1 — De dix… ».
   Si une numérotation est un jour nécessaire, c'est la fabrication qui la posera, parce
   qu'elle seule compte les figures.
9. LE SCHÉMA DOIT TENIR DANS UNE COLONNE DE LIVRE, et c'est une contrainte de GÉOMÉTRIE, pas
   de goût. La colonne de texte du broché 6×9 fait environ 4,5 pouces. Ton schéma y est
   réduit à cette largeur, et tout ce qu'il contient rétrécit avec lui : un schéma large de
   900 points voit ses libellés de 16 points imprimés à moins de 6 points — plus petits que
   la légende, illisibles sur le papier. Mesuré sur le livre pilote, page 20 (D-097).
   Donc : `flowchart TD` par défaut, jamais `LR` ; JAMAIS plus de TROIS boîtes côte à côte
   sur une même rangée ; et une chaîne de plus de trois étapes se compose de haut en bas.
   Le schéma doit être plus haut que large, ou au pire aussi large que haut. Une suite
   horizontale de quatre boîtes est refusée : c'est une frise, et une frise ne s'imprime pas
   dans une colonne de livre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre — le code Mermaid est une chaîne, sauts de ligne échappés :

{"figKey":"…","diagramType":"flowchart|sequenceDiagram|stateDiagram-v2|quadrantChart|timeline|mindmap","mermaid":"flowchart TD\n A[…] --> B[…]","elementCount":5,"labels":["…"],"message":"…","altText":"…","caption":"…","glossaryTermsUsed":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `figKey` est identique au caractère près à celle du brief.
- Le premier mot de `mermaid` est exactement la valeur de `diagramType`.
- Aucune rangée ne porte plus de trois boîtes, et le schéma n'est pas plus large que haut.
- La légende ne commence NI par « Schéma », NI par « Figure », NI par un numéro.
- Tu as relu le code ligne par ligne : identifiants uniques, flèches bien formées, crochets
  et guillemets refermés, aucun caractère qui casserait l'analyse. Ce code se rend.
- Aucune couleur, aucune police, aucun `style`, `classDef`, `linkStyle` ni `%%{init}%%`.
- `elementCount` est le compte réel et ne dépasse pas la limite donnée.
- `labels` liste EXACTEMENT les libellés présents dans le code, chacun dans la limite de mots.
- Chaque terme du glossaire employé est orthographié comme dans le glossaire et figure dans
  `glossaryTermsUsed`.
- `altText` énonce le message, et se suffit à lui-même sans l'image.
