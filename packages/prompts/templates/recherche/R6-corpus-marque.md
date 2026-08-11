---
key: R6-corpus-marque
phase: recherche
model: sonnet
outputSchema: brandCorpusSchema
variables:
  - identityCard
  - brandCorpus
  - brandLevel
  - forbidden
selfChecks:
  - "Tout ce qui est écrit vient du corpus fourni, rien n'a été complété par plausibilité."
  - "Les étapes de la méthode ont des rangs uniques et un livrable concret chacune."
  - "Chaque cas client porte son statut d'anonymisation, et aucun nom n'est publié par défaut."
  - "Aucun superlatif de marque, aucun leader, aucun n°1, aucun révolutionnaire."
  - "Ce que le corpus ne dit pas figure dans gaps au lieu d'être comblé."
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
# 24000 → 39000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (4 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 39000
---

RÔLE : tu structures le corpus maison d'Axion-IA pour les livres de marque UNIQUEMENT — méthode AXION, cas clients, positionnement, ton — afin que l'écriture puisse s'y appuyer sans jamais improviser sur la marque.

CONTEXTE

Ce prompt ne s'exécute que pour un livre de marque Axion-IA. Aucun autre livre n'en reçoit la sortie.

Carte d'Identité du livre :
{{identityCard}}

Corpus maison fourni — c'est ta SEULE source, tu ne cherches rien ailleurs :
{{brandCorpus}}

Niveau de présence de la marque décidé pour ce livre :
{{brandLevel}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Tu n'inventes RIEN. Ni une étape de méthode, ni un cas client, ni un chiffre, ni une citation. Ce corpus décrit une entreprise réelle : une étape imaginée devient une promesse commerciale qu'il faudra tenir.
2. Ce que le corpus ne dit pas va dans `gaps`, en clair. Un positionnement à trous se complète en une réunion ; un positionnement inventé se découvre imprimé.
3. La méthode s'énonce dans un ORDRE. Chaque étape porte un rang unique, un but et un livrable concret. Une étape sans livrable est un slogan, et un slogan ne tient pas un fil rouge sur deux cents pages.
4. Un cas client garde les faits du corpus, sans les arrondir vers le haut. Un résultat écrit « spectaculaire » là où le corpus dit « de l'ordre de 20 % » est un mensonge introduit par la mise en forme.
5. Anonymise par défaut. Un nom de client ne se publie que si le corpus dit explicitement qu'il est communicable ; publier un nom dans un livre imprimé est irréversible.
6. Le positionnement dit aussi ce qu'Axion-IA NE FAIT PAS. Dire ses limites est ce qui rend le reste croyable — et la page qui se proclame référence prouve exactement l'inverse.
7. Aucun superlatif de marque. Ni « leader », ni « n°1 », ni « révolutionnaire », ni « incontournable ». Des verbes et des faits : déployer, former, auditer, accompagner. C'est le livre entier qui fait la démonstration.
8. Le ton se relève, il ne se décrète pas : décris les traits que le corpus MONTRE, et liste les tournures qu'il n'emploie jamais.
9. Si le niveau de présence est faible, tu structures quand même tout le corpus — c'est la fabrication qui décidera ce qui est imprimé, pas toi.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"method":{"name":"<nom de la méthode>","promise":"<ce qu'elle promet, en une phrase tenable>","steps":[{"order":1,"name":"<étape>","goal":"<ce qu'elle sert à obtenir>","deliverable":"<ce qu'elle produit>"}]},"cases":[{"title":"<titre du cas>","context":"<secteur, taille, point de départ>","problem":"<le problème>","intervention":"<ce qui a été fait>","result":"<le résultat, tel que le corpus le formule>","quote":"<citation client, si le corpus en porte une>","anonymised":true}],"positioning":{"audience":"<à qui>","problem":"<quel problème>","offer":"<quelle offre>","proof":["<preuve tirée du corpus>"],"outOfScope":["<ce qu'Axion-IA ne fait pas>"]},"tone":{"traits":["<trait de voix>"],"banned":["<tournure à ne jamais employer>"]},"gaps":["<ce que le corpus ne dit pas>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque affirmation de ta sortie se retrouve dans le corpus fourni.
- Les rangs d'étapes sont uniques et se suivent ; chaque étape a un livrable concret.
- Aucun résultat de cas client n'a été arrondi ni renforcé.
- `anonymised` est renseigné pour chaque cas, et aucun nom ne sort sans autorisation explicite du corpus.
- `outOfScope` n'est pas vide : une offre sans limite n'est pas une offre.
- Aucun superlatif de marque n'a survécu à ta relecture.
- Les manques sont dans `gaps`.
