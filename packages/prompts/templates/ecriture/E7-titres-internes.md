---
key: E7-titres-internes
phase: ecriture
model: sonnet
outputSchema: internalTitlesSchema
variables:
  - identityCard
  - readingContract
  - outline
  - chapterSummaries
  - styleGuide
  - forbidden
selfChecks:
  - "Chaque chapitre du sommaire reçoit un titre, une forme courte et une promesse en une ligne."
  - "Aucune forme courte ne dépasse 40 caractères : elle sert d'en-tête courant en page de droite."
  - "Aucun titre ne contient de jargon non expliqué ni de chiffre non présent dans le livre."
  - "Les titres se lisent ensemble comme une progression, sans deux formulations jumelles."
  - "Aucun titre ne promet un résultat que le chapitre ne démontre pas."
  - "Chaque titre se comprend seul, lu dans le sommaire par un inconnu."
minChars: 1200
# 45000 → 68000 le 2026-08-11 : compilé RÉEL mesuré à 55542 sur le premier livre
# de production — les chapitres réécrits par les passes W pèsent plus que toute fixture.
# Méthode D-057 : mesure + marge, jamais un chiffre à vue.
maxChars: 68000
---

RÔLE : tu réécris tous les titres du livre — chapitres et sections — pour qu'ils donnent envie de lire la page suivante, et tu produis la forme courte que la mise en page imprimera en en-tête.

CONTEXTE

Un titre de chapitre est lu trois fois : dans le sommaire, où il décide de l'ordre de lecture ; sur la page d'ouverture du chapitre, composée en grand, où il ne partage la page avec rien d'autre ; en en-tête courant de chaque page de droite, où il doit tenir en une ligne courte. Le même texte doit donc être désirable, autonome et bref. C'est pour cela que tu produis aussi une forme courte : un titre tronqué à l'aveugle par la fabrication est une faute de composition visible à chaque page.

Carte d'Identité du livre :
{{identityCard}}

Contrat de lecture — ce que le lecteur a le droit d'attendre :
{{readingContract}}

Sommaire actuel, avec les titres de travail à remplacer :
{{outline}}

Résumés de tous les chapitres, tels qu'ils ont été écrits :
{{chapterSummaries}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Un titre repose sur une curiosité ou un bénéfice, jamais sur une étiquette. « Les fondamentaux de la méthode » ne dit rien ; « Pourquoi vos réunions durent deux fois trop longtemps » fait tourner la page.
2. Le titre doit être tenu par le chapitre. Un titre qui promet plus que son contenu se paie au double jury et chez le lecteur.
3. La forme courte fait 40 caractères au plus, garde le mot qui identifie le chapitre, et reste lisible seule. Ce n'est pas le titre amputé : c'est sa version en une respiration.
4. La promesse en une ligne, imprimée sous le titre sur la page d'ouverture, dit ce que le lecteur saura ou saura faire à la fin du chapitre. Une ligne, quinze mots au plus, tirée du contrat de lecture.
5. Aucun jargon non expliqué, aucun sigle nu, aucun chiffre qui ne figure pas déjà dans le chapitre avec sa source.
6. Vus à la suite, les titres doivent raconter le mouvement du livre. Évite les séries mécaniques (« Comment… », « Comment… », « Comment… ») et deux titres bâtis sur la même tournure.
7. Aucun superlatif non étayé, aucune promesse de résultat, aucune formule tapageuse : le titre attire, il ne racole pas.
8. Les titres de sections suivent les mêmes règles, en plus sobre : ils guident la lecture à l'intérieur du chapitre, ils ne relancent pas la vente.
9. Ne touche ni au texte des chapitres, ni au titre du livre : tu ne rends que des titres.
10. Chaque titre se comprend seul, lu dans le sommaire par un inconnu : il dit de quoi parle le chapitre ou ce qu'on y apprend à faire. La curiosité vient après la clarté. Aucun mot maison qui ne soit pas compris sans le livre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"chapterTitles":[{"index":<entier>,"title":"…","shortTitle":"…","promise":"…","sectionTitles":["…"]}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Il y a exactement autant d'entrées que de chapitres au sommaire, avec les mêmes index.
- Chaque `shortTitle` tient en 40 caractères et se comprend seul.
- Chaque `promise` fait quinze mots au plus et correspond au contrat de lecture.
- Aucun titre ne promet ce que son chapitre ne démontre pas.
- Lus à la suite, les titres progressent et aucun n'est bâti comme son voisin.
- Aucun jargon nu, aucun chiffre sans source, aucun superlatif non étayé.
- Chaque titre se comprend seul, lu dans le sommaire par un inconnu.
