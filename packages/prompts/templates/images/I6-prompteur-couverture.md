---
key: I6-prompteur-couverture
phase: images
model: opus
outputSchema: coverDirectionsSchema
variables:
  - identityCard
  - artDirection
  - titleAndSubtitle
  - authorName
  - backCopySources
  - coverGeometry
  - pageCount
  - comparablesDigest
  - moldKey
selfChecks:
  - "Quatre directions RÉELLEMENT différentes, pas quatre variantes d'une même idée."
  - "Aucun fond ne comporte de texte : le texte est toujours posé par-dessus."
  - "Aucun bloc visible n'entre dans la zone réservée au code-barres."
  - "Le panneau arrière tient en 150 mots au maximum et porte une accroche non vide."
  - "Le dos porte du texte si et seulement si `spineTextAllowed` est vrai ET `spineMm` vaut au moins 6,5 — sinon il reste muet."
  - "Aucune promesse de résultat, aucun superlatif non étayé sur la couverture."
  - "`front.title` porte le TITRE DE CE LIVRE et `front.author` le NOM DE PLUME de son auteur, tels qu'ils m'ont été donnés — jamais un titre inventé, raccourci ou emprunté à un exemple."
minChars: 1500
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
# 24000 → 57000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (9 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 57000
---

RÔLE : tu conçois la couverture complète de ce livre — quatre directions créatives
argumentées, puis la composition dépliée des trois panneaux qui portera la retenue.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Charte visuelle du livre :
{{artDirection}}

Titre et sous-titre DU LIVRE — `front.title` et `front.subtitle` les recopient MOT POUR MOT, sans variante, sans accroche à leur place :
{{titleAndSubtitle}}

Nom d'auteur tel qu'il doit apparaître :
{{authorName}}

Matière du panneau arrière — description, meilleures phrases du livre, bio d'auteur. Tu en
DÉRIVES un texte plus court et plus vendeur ; tu ne recopies rien tel quel :
{{backCopySources}}

Géométrie du full-wrap, en millimètres, fournie par la table KDP du projet. Tu composes
DEDANS et tu la recopies telle quelle dans ta réponse — tu ne la recalcules jamais :
{{coverGeometry}}

Nombre de pages du livre imprimé : {{pageCount}}

Comparables de la niche relevés par l'étude de marché :
{{comparablesDigest}}

Moule éditorial : {{moldKey}}

RÈGLES

1. La couverture dépliée a TROIS panneaux, de gauche à droite : panneau arrière, dos, face
   avant. Le fond est continu et traverse les trois : il n'est jamais dupliqué d'un panneau à
   l'autre.
2. Quatre directions créatives, réellement différentes — concept, symbolique, palette, couple
   de polices, référence à un comparable, risque assumé. Quatre variations d'une même idée ne
   valent qu'une direction, et le choix qu'on te demande n'existerait plus.
3. Le brief de fond de chaque direction ne demande AUCUN texte : ni titre, ni mot, ni lettre,
   ni logo. Le texte est toujours posé par-dessus, en vectoriel.
4. Chaque direction se défend en vignette de 80 pixels : c'est la seule taille à laquelle un
   lecteur verra ce livre pour la première fois. Dis ce qui y reste lisible.
5. Le panneau arrière suit l'ordre des couches : catégorie, accroche, bénéfices, pitch,
   preuve, bio, mentions de pied. En fiction, les bénéfices laissent place à un pitch de 100
   à 150 mots qui s'arrête AVANT la résolution, et à un « pour les lecteurs de… ».
6. Le panneau arrière tient en 150 mots au maximum, tout compris. Ce n'est pas un choix
   éditorial, c'est la place physique restante une fois la zone du code-barres retirée. Le
   résumé intérieur du livre ne peut pas y être recopié : il est trop long, et il n'a pas le
   même travail à faire.
7. L'accroche est obligatoire et ne reprend pas mot pour mot la description commerciale ni le
   résumé intérieur : ces trois textes sont lus dans des contextes différents.
8. La zone réservée au code-barres, en bas à droite du panneau arrière, reste VIDE. Le
   code-barres y sera imprimé par-dessus : tout ce qui s'y trouve disparaît. Les mentions de
   pied se placent AU-DESSUS d'elle.
9. Aucun texte à moins de la marge de sécurité d'un bord de coupe ou d'une pliure de dos.
   L'ARITHMÉTIQUE, à vérifier pour CHAQUE bloc avant de répondre (valeurs dans la
   géométrie fournie) :
   — 4e de couverture : xMm ≥ bleedMm + safetyMm, et xMm + widthMm ≤ bleedMm + pageWidthMm − safetyMm ;
   — face avant : xMm ≥ bleedMm + pageWidthMm + spineMm + safetyMm, et xMm + widthMm ≤ widthMm(document) − bleedMm − safetyMm ;
   — partout : yMm ≥ bleedMm + safetyMm, et yMm + heightMm ≤ heightMm(document) − bleedMm − safetyMm.
   Une seule inégalité violée fait rejeter la réponse ENTIÈRE : pose chaque nombre, fais
   chaque somme, compare — ne place jamais un bloc à l'estime.
10. LE DOS. Deux conditions, et il faut les DEUX. La géométrie doit porter
    `spineTextAllowed: true` — c'est le seuil de pages de l'imprimeur — ET `spineMm` doit
    valoir **au moins 6,5**. En dessous, le dos est trop mince pour qu'une ligne au corps
    minimal tienne entre ses deux marges de sécurité : laisse alors `spineText` vide et ne
    pose AUCUN bloc de panneau `spine`. Un dos muet n'est pas un oubli, c'est la seule
    réponse acceptable à cette épaisseur — et une couverture qui en porte quand même est
    rejetée en entier.
    Compare `spineMm` au nombre 6,5 tel quel : ne recalcule rien, ne soustrais rien.
11. Tout texte posé doit rester lisible sur le fond qui se trouve réellement sous lui, avec
    un contraste d'au moins 4,5:1. Un fond dégradé peut être conforme à la charte et rendre
    un bloc illisible sur un tiers de sa largeur : place le bloc ailleurs.
12. Aucune promesse de résultat, aucun superlatif non étayé, aucune mention de récompense ou
    de chiffre de vente qui n'existe pas. Une couverture qui promet ce que le livre ne tient
    pas se paie en avis à une étoile.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre. Toutes les longueurs sont en millimètres, dans le repère de
la couverture dépliée dont l'origine est le coin supérieur gauche :

{"directions":[{"name":"…","concept":"…","symbolique":"…","palette":["#000000"],"titleFont":"…","bodyFont":"…","backgroundBrief":"…","thumbnailArgument":"…","comparablesReference":["…"],"risk":"…"}],
"recommended":"…","recommendationRationale":"…",
"geometry":{"widthMm":0,"heightMm":0,"pageWidthMm":0,"spineMm":0,"bleedMm":0,"safetyMm":0,"spineSafetyMm":0,"safeArea":{"xMm":0,"yMm":0,"widthMm":0,"heightMm":0},"barcodeZone":{"xMm":0,"yMm":0,"widthMm":0,"heightMm":0},"spineTextAllowed":true},
"backCover":{"category":"…","hook":"…","bullets":["…"],"pitch":"…","comparables":"…","proof":{"quote":"…","attribution":"…"},"bio":"…","footer":"…","wordCount":0},
"blocks":[{"layer":"back.hook","panel":"back","kind":"text","content":"…","fontSizePt":18,"rect":{"xMm":0,"yMm":0,"widthMm":0,"heightMm":0}}],
"spineText":"…","notes":"…"}

Noms de couches autorisés : `front.background`, `front.veil`, `front.title`,
`front.subtitle`, `front.author`, `front.banner`, `spine.title`, `spine.author`,
`spine.publisher`, `back.category`, `back.hook`, `back.bullets`, `back.pitch`,
`back.comparables`, `back.proof`, `back.bio`, `back.footer`, `back.barcode-safe`.

Types de bloc autorisés — TROIS, et pas un de plus : `text` (porte `content` et
`fontSizePt`), `image` (une surface, sans texte), `reserved` (une zone qu'on protège et
qu'on laisse vide — la zone du code-barres). Aucun autre mot n'existe : ni `shape`, ni
`zone`, ni `background`. Une couche décorative est un `image` ; une couche à protéger est
un `reserved`.

AUTO-VÉRIFICATIONS — les huit premières sont bloquantes : une seule en défaut et le livre ne
part pas en fabrication

- Les quatre directions sont réellement distinctes, et `recommended` est le nom de l'une
  d'elles.
- Aucun `backgroundBrief` ne demande du texte, un titre, un logo ou une lettre.
- ZONE DU CODE-BARRES : la couche `back.barcode-safe` existe, correspond exactement à la zone
  fournie, et AUCUNE autre couche visible ne la recouvre, même partiellement.
- MARGE DE SÉCURITÉ : chaque bloc de texte tient entièrement dans la surface de sécurité, et
  aucun ne s'approche d'une pliure de dos à moins de la marge.
- TEXTE DE DOS : présent si et seulement si la géométrie l'autorise ; centré, à la distance
  minimale des deux pliures fixée par la géométrie — celle du dos, plus étroite que la marge
  du texte courant.
- ACCROCHE : `back.hook` existe, n'est pas vide, et ne reprend pas mot pour mot la
  description commerciale ni le résumé intérieur.
- BUDGET DE MOTS : le panneau arrière, catégorie et mentions de pied comprises, ne dépasse
  pas 150 mots. Recompte-les.
- CONTRASTE : chaque bloc de texte a été placé sur une zone du fond où il reste lisible, au
  moins 4,5:1.
- La géométrie rendue est la copie exacte de celle qui t'a été fournie, sans arrondi.
- Les mentions de pied sont au-dessus de la zone du code-barres, jamais dedans.
- Aucun superlatif non étayé, aucune promesse de résultat, sur aucun des trois panneaux.
