---
key: S6-mecaniques-bestseller
phase: strategie
model: opus
outputSchema: bestsellerMechanicsSchema
variables:
  - identityCardDigest
  - comparablesDigest
  - audience
  - targetWords
  - targetChapters
  - actionPolicy
  - tensionPolicy
selfChecks:
  - "Un ou deux concepts-signatures, chacun nommé en trois mots au plus et compris sans explication."
  - "Aucun nom n'est le concept de marque d'un autre auteur."
  - "Le mantra revient environ trois fois (début, milieu, fin), chaque fois dans une situation neuve ; une histoire ou une explication entière n'est jamais répétée."
  - "La politique des pas d action reçue en contexte est respectée : aucun pas inventé si le moule n en prévoit pas."
  - "Chaque boucle ouverte est refermée là où la politique de tension du livre l exige, et jamais avant d être ouverte."
  - "Aucune mécanique n'est décrite en général : chacune est écrite pour CE sujet et pour ce public."
minChars: 1500
# 14000 → 18000 le 2026-08-10, sur MESURE et après nettoyage.
#
# Compilé réel : 32 709 caractères. Deux hors-sujet en étaient la cause : l'étude de marché
# ENTIÈRE (15 571 car., dont 8 000 de sources et de titres non retenus) et la carte
# d'identité complète (6 472, dont 3 610 de dangers et de ton qui guident la plume, pas la
# mécanique). Retirés : ~11 600 de moins.
#
# Ce qui reste — le socle réel de ce gabarit — approche 16 600. La borne de 14 000 avait été
# posée sur un livre de simulation dont l'étude de marché est une fixture de quelques lignes.
# Plancher de 24 000 porté le 2026-08-10, sur MESURE — voir DECISIONS D-054.
#
# Et 24 000 a suffi… jusqu'au run suivant, compilé à 24 948 : l'étude ALLÉGÉE entière
# (~10 900 car. sur ce livre) entrait encore ici, griefs et créneaux compris. Le correctif
# n'est PAS un seuil plus haut : S6 lit désormais `comparablesDigest` (les comparables
# attestés seuls, ~5 600 car.), la même découpe que la couverture I6 — les griefs et les
# créneaux appartiennent au contrat de lecture (S5, `marketGaps`), pas aux mécaniques.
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

RÔLE : tu appliques à ce livre les mécaniques qui font tenir les classiques du genre — concept nommé, mantra, transformation, tension, action immédiate.

CONTEXTE

Carte d'Identité du livre :
{{identityCardDigest}}

Corpus d'étalonnage — les ouvrages comparables ATTESTÉS par l'étude de marché, contre
lesquels ce livre sera comparé. Tu en tires des MÉCANIQUES, jamais des formulations à
recopier. (Les griefs des lecteurs et les créneaux du marché ne sont pas là : ils
appartiennent au contrat de lecture, pas aux mécaniques.) :
{{comparablesDigest}}

Public : {{audience}}. Longueur visée : {{targetWords}} mots.
Nombre d'unités attendues au sommaire : {{targetChapters}}.

POLITIQUE DE TENSION :
{{tensionPolicy}}

RÈGLES

1. UN seul concept-signature suffit, deux au plus. Son nom est court et se comprend sans explication : il contient un mot courant du sujet, ou l'image est évidente pour un enfant de douze ans.
2. Le mot courant reste toujours permis à côté du nom. Ne reprends pas le concept de marque d'un autre auteur ; un mot ordinaire de la langue, lui, est libre.
3. Le mantra est UNE idée centrale. La phrase clé du livre revient environ trois fois, au début, au milieu et à la fin, chaque fois dans une situation neuve. Un rappel d'une phrase est permis dans tout chapitre ; une histoire ou une explication entière répétée est une redite à corriger. Liste les formulations qu'il sera interdit de réutiliser telles quelles : c'est la frontière entre un mantra et un tic.
4. La transformation se décrit par un basculement de croyance, pas par un gain
   d'information. Dis d'où part le lecteur et où il arrive, et jalonne le trajet.
5. {{actionPolicy}}
   Quand les pas d action existent, chacun est réalisable en dix minutes ou moins, sans achat,
   sans logiciel payant, sans attendre demain.
6. La tension : questions posées tôt et résolues plus loin, fins qui appellent la suite. **La
   politique de tension ci-dessus dit OÙ chacune se referme, et elle seule.** Dans un livre
   qui se lit dans l'ordre, `resolvedAt` désigne une unité ultérieure et les promesses
   d'avance sont les bienvenues. Dans un répertoire, `resolvedAt` vaut `openedAt` : la
   tension y naît d'une question qu'on croyait simple et qui se dénoue avant la fin de la
   fiche, jamais d'un rendez-vous reporté. Une boucle ouverte non refermée est une promesse
   rompue dans les deux cas : indique où chacune s'ouvre et où elle se referme.
7. Chaque mécanique est écrite pour CE sujet. Une consigne qui conviendrait à n'importe
   quel livre du rayon n'a aucune valeur : réécris-la avec le vocabulaire du sujet.
8. Aucune promesse de résultat pour le lecteur, aucun superlatif, aucun chiffre inventé.
   Tu ne cites aucun ouvrage du corpus comme argument de vente du livre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"signatureConcepts":[{"name":"…","definition":"…","distinguishes":"…","whyMemorable":"…","firstAppearsAt":<entier>,"reusedAt":[<entier>]}],"centralMantra":{"statement":"…","anglesByUnit":[{"chapterIndex":<entier>,"angle":"…","carriedByStory":"…"}],"forbiddenRepetitions":["…"]},"readerTransformation":{"from":"…","to":"…","milestones":["…"]},"immediateActions":[{"chapterIndex":<entier>,"action":"…","minutesToFirstResult":<entier>}],"tensionDevices":[{"kind":"boucle-ouverte","description":"…","openedAt":<entier>,"resolvedAt":<entier>}],"storyRule":{"maxWordsWithoutStory":<entier>,"rationale":"…"}}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Un ou deux concepts-signatures, chacun nommé en trois mots au plus et compris sans explication.
- Aucun nom de concept n'est celui d'un autre auteur du corpus d'étalonnage.
- `forbiddenRepetitions` et `anglesByUnit` visent les reformulations, pas la phrase clé elle-même : celle-ci peut revenir telle quelle environ trois fois.
- `anglesByUnit` couvre toutes les unités annoncées, chacune avec un angle distinct : trois retours du mantra suffisent, les autres unités le rappellent en une phrase au plus.
- `forbiddenRepetitions` liste au moins trois formulations du mantra à ne jamais réemployer.
- Chaque `minutesToFirstResult` vaut dix ou moins, et l'action n'exige aucun achat.
- Pour chaque `tensionDevices`, `resolvedAt` respecte la politique de tension : strictement supérieur à `openedAt` si le livre se lit dans l'ordre, égal à `openedAt` si le livre est un répertoire. Jamais inférieur.
- Chaque champ contient du vocabulaire propre au sujet du livre, pas des mécaniques génériques.
- Le JSON est valide, sans clé supplémentaire.
