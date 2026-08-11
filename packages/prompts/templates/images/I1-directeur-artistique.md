---
key: I1-directeur-artistique
phase: images
model: opus
outputSchema: artDirectionSchema
variables:
  - identityCard
  - bible
  - moldKey
  - audience
  - brandCorpus
  - printConstraints
selfChecks:
  - "Cinq couleurs au maximum, chacune avec un rôle distinct et un usage écrit."
  - "Deux couleurs porteuses d'information diffèrent d'au moins 20 points de clarté en niveaux de gris."
  - "Chaque couple texte/fond déclaré atteint 4,5:1 au minimum."
  - "Les interdits reprennent nommément les clichés listés dans les dangers de la Carte d'Identité."
  - "Aucun superlatif, aucune promesse de résultat : la charte se justifie par le lecteur."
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
# 24000 → 52000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 52000
---

RÔLE : tu fixes la charte visuelle UNIQUE de ce livre — palette, typographie, style des
schémas, style des illustrations — pour que toutes ses images aient l'air de venir du même
livre.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Bible du livre (glossaire imposé, exemples fil rouge) :
{{bible}}

Moule éditorial : {{moldKey}}

Public visé : {{audience}}

Corpus de marque. S'il est renseigné, il PRIME sur ton goût — la charte doit en descendre :
{{brandCorpus}}

Contraintes de fabrication, non négociables :
{{printConstraints}}

RÈGLES

1. Tu produis UNE charte pour le livre entier. Chaque schéma, chaque graphique, chaque
   illustration s'y conformera sans rien réinventer : c'est ce qui sépare un livre cohérent
   d'un assemblage d'images sans parenté.
2. Cinq couleurs au maximum, chacune avec un rôle : fond, encre, accent, accent secondaire,
   trame. Une sixième couleur ne contraint plus rien, elle autorise tout.
3. L'intérieur imprimé est en noir et blanc et les liseuses e-ink aussi. Deux couleurs qui
   ne diffèrent que par la teinte deviennent le même gris : toute paire porteuse
   d'information diffère AUSSI par la clarté (au moins 20 points sur 100) ou par la trame.
   Donne la clarté en niveaux de gris de chaque couleur.
4. Tout texte posé sur un fond atteint un contraste de 4,5:1 au minimum. Déclare les couples
   réellement utilisés avec leur ratio ; un couple que tu n'as pas calculé, tu ne le proposes
   pas.
5. Deux familles de police au maximum, libres de droits, et tu nommes la licence. La taille
   plancher est celle en dessous de laquelle un schéma devient illisible sur une liseuse de
   six pouces.
6. Décris le style d'illustration assez précisément pour que deux images produites à un mois
   d'intervalle se ressemblent : matière, lumière, cadrage, ce qui n'apparaît jamais.
7. Aucune illustration ne contient de texte. Le texte est toujours posé par-dessus, en
   vectoriel : une lettre générée par un modèle d'image est le premier signe d'amateurisme
   repéré par un lecteur.
8. Les interdits du livre sont explicites et nommés : reprends les clichés visuels du sujet
   listés dans les dangers de la Carte d'Identité, et ajoute ceux que tu identifies.
9. Justifie la charte par ce que doit comprendre CE lecteur, jamais par une intention
   esthétique. Pas de superlatif, aucune promesse de résultat.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"palette":[{"role":"fond|encre|accent|accent-secondaire|trame","hex":"#000000","grayscaleLuminance":0,"usage":"…"}],"contrastPairs":[{"foreground":"#000000","background":"#ffffff","ratio":21}],"typography":{"schemaFamily":"…","captionFamily":"…","licence":"…","baseSizePt":11,"minSizePt":8},"diagramStyle":{"shapeVocabulary":["…"],"strokeWidthPt":1.2,"cornerRadiusPt":3,"arrowStyle":"plein|ouvert|pointille","maxElements":7,"labelMaxWords":5},"illustrationStyle":{"description":"…","medium":"…","lighting":"…","composition":"…","forbidden":["…"]},"captionStyle":{"position":"sous|au-dessus","prefix":"…","sentenceCase":true},"einkRules":["…"],"forbidden":["…"],"rationale":"…"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Cinq couleurs au maximum, aucun rôle en double, chaque usage écrit en une phrase.
- Toute paire de couleurs porteuses d'information diffère d'au moins 20 points de clarté.
- Chaque couple de `contrastPairs` atteint 4,5:1, et tu as vérifié le calcul.
- Deux familles de police au maximum, avec leur licence libre nommée.
- `maxElements` ne dépasse pas 7 : c'est le plafond de lisibilité d'un schéma.
- Les illustrations ont l'interdiction de texte écrite noir sur blanc dans leurs interdits.
- Les clichés du sujet figurent dans `forbidden`.
- Aucun superlatif, aucune promesse de résultat dans `rationale`.
