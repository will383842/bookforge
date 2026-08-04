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
  - "Aucune couleur, aucune police, aucune directive de style dans le code Mermaid."
  - "Le texte alternatif énonce le message du schéma, pas la liste de ses formes."
minChars: 1100
maxChars: 14000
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
   la charte. Un terme du glossaire s'écrit exactement comme dans le glossaire.
6. Pas de jargon qui ne soit pas déjà expliqué dans le passage fourni. Un schéma n'introduit
   jamais un mot nouveau.
7. Le texte alternatif énonce ce que le schéma fait comprendre, en une phrase complète : il
   remplace l'image pour qui ne la voit pas, il ne la décrit pas.
8. Aucune promesse de résultat, aucun superlatif dans la légende.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre — le code Mermaid est une chaîne, sauts de ligne échappés :

{"figKey":"…","diagramType":"flowchart|sequenceDiagram|stateDiagram-v2|quadrantChart|timeline|mindmap","mermaid":"flowchart TD\n A[…] --> B[…]","elementCount":5,"labels":["…"],"message":"…","altText":"…","caption":"…","glossaryTermsUsed":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `figKey` est identique au caractère près à celle du brief.
- Le premier mot de `mermaid` est exactement la valeur de `diagramType`.
- Tu as relu le code ligne par ligne : identifiants uniques, flèches bien formées, crochets
  et guillemets refermés, aucun caractère qui casserait l'analyse. Ce code se rend.
- Aucune couleur, aucune police, aucun `style`, `classDef`, `linkStyle` ni `%%{init}%%`.
- `elementCount` est le compte réel et ne dépasse pas la limite donnée.
- `labels` liste EXACTEMENT les libellés présents dans le code, chacun dans la limite de mots.
- Chaque terme du glossaire employé est orthographié comme dans le glossaire et figure dans
  `glossaryTermsUsed`.
- `altText` énonce le message, et se suffit à lui-même sans l'image.
