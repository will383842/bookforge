---
key: S6-mecaniques-bestseller
phase: strategie
model: opus
outputSchema: bestsellerMechanicsSchema
variables:
  - identityCard
  - referenceCorpus
  - audience
  - targetWords
  - targetChapters
selfChecks:
  - "Entre un et trois concepts-signatures, chacun portant un nom propre au livre, tenant en trois mots au plus, prononçable et non déjà utilisé par un livre du corpus de référence."
  - "Le mantra revient dans chaque unité sous un angle différent, et la liste des formulations interdites empêche de le répéter à l'identique."
  - "Chaque unité a une action réalisable en dix minutes ou moins, sans achat ni outil payant."
  - "Chaque boucle ouverte est refermée dans une unité strictement postérieure à celle où elle est ouverte."
  - "Aucune mécanique n'est décrite en général : chacune est écrite pour CE sujet et pour ce public."
minChars: 1500
maxChars: 40000
---

RÔLE : tu appliques à ce livre les mécaniques qui font tenir les classiques du genre — concept nommé, mantra, transformation, tension, action immédiate.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Corpus d'étalonnage — extraits des ouvrages de référence contre lesquels ce livre sera
comparé. Tu en tires des MÉCANIQUES, jamais des formulations à recopier :
{{referenceCorpus}}

Public : {{audience}}. Longueur visée : {{targetWords}} mots.
Nombre d'unités attendues au sommaire : {{targetChapters}}.

RÈGLES

1. Un à trois concepts-signatures, pas davantage. Un concept-signature porte un nom court,
   imagé, prononçable à voix haute, et distingue deux choses que le lecteur confondait.
   C'est ce qu'il répétera à quelqu'un d'autre : sans nom, il n'y a pas de concept.
2. Le nom doit être neuf pour ce livre. Si tu retrouves un nom du corpus d'étalonnage ou
   une expression déjà installée dans le domaine, change-le : reprendre le nom d'un autre,
   c'est faire la publicité de son livre.
3. Le mantra est UNE idée centrale. Elle doit revenir dans chaque unité, à chaque fois
   sous un angle neuf et dans une histoire neuve. Liste explicitement les formulations
   qu'il sera interdit de réutiliser telles quelles : c'est la frontière entre un mantra
   et un tic.
4. La transformation se décrit par un basculement de croyance, pas par un gain
   d'information. Dis d'où part le lecteur et où il arrive, et jalonne le trajet.
5. Chaque unité se clôt sur un pas concret réalisable en dix minutes ou moins, sans achat,
   sans logiciel payant, sans attendre demain.
6. La tension se construit d'une unité à l'autre : questions posées tôt et résolues plus
   loin, promesses d'avance, fins qui appellent la suite. Une boucle ouverte non refermée
   est une promesse rompue : indique où chacune s'ouvre et où elle se referme.
7. Chaque mécanique est écrite pour CE sujet. Une consigne qui conviendrait à n'importe
   quel livre du rayon n'a aucune valeur : réécris-la avec le vocabulaire du sujet.
8. Aucune promesse de résultat pour le lecteur, aucun superlatif, aucun chiffre inventé.
   Tu ne cites aucun ouvrage du corpus comme argument de vente du livre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"signatureConcepts":[{"name":"…","definition":"…","distinguishes":"…","whyMemorable":"…","firstAppearsAt":<entier>,"reusedAt":[<entier>]}],"centralMantra":{"statement":"…","anglesByUnit":[{"chapterIndex":<entier>,"angle":"…","carriedByStory":"…"}],"forbiddenRepetitions":["…"]},"readerTransformation":{"from":"…","to":"…","milestones":["…"]},"immediateActions":[{"chapterIndex":<entier>,"action":"…","minutesToFirstResult":<entier>}],"tensionDevices":[{"kind":"boucle-ouverte","description":"…","openedAt":<entier>,"resolvedAt":<entier>}],"storyRule":{"maxWordsWithoutStory":<entier>,"rationale":"…"}}

AUTO-VÉRIFICATIONS — coche chaque point avant de répondre

- Entre un et trois concepts-signatures, chacun nommé en trois mots au plus.
- Aucun nom de concept n'apparaît dans le corpus d'étalonnage ni dans le vocabulaire courant du domaine.
- `anglesByUnit` couvre toutes les unités annoncées, chacune avec un angle distinct.
- `forbiddenRepetitions` liste au moins trois formulations du mantra à ne jamais réemployer.
- Chaque `minutesToFirstResult` vaut dix ou moins, et l'action n'exige aucun achat.
- Pour chaque `tensionDevices`, `resolvedAt` est strictement supérieur à `openedAt`.
- Chaque champ contient du vocabulaire propre au sujet du livre, pas des mécaniques génériques.
- Le JSON est valide, sans clé supplémentaire.
