---
key: E0-preambule
phase: ecriture
model: sonnet
outputSchema: preambuleSchema
variables:
  - identityCard
  - outline
  - readingContract
  - audience
  - styleGuide
  - targetWords
  - pieceWordBudget
  - forbidden
selfChecks:
  - "Les trois questions sont traitées : pourquoi ce livre existe, à qui il s'adresse, comment le lire."
  - "Le texte suit la personne grammaticale tranchée par le guide de style, et ne parle jamais du livre comme d'un objet tiers."
  - "Aucun chiffre, aucune promesse de résultat, aucun superlatif non étayé."
  - "Aucune balise du pivot n'est employée : le préambule est du texte courant."
  - "Le compte de mots annoncé est le compte réel, dans la fourchette demandée."
minChars: 1200
# 53000 → 125000 le 2026-08-12 (D-076) — sur DÉCOMPOSITION du prompt réel, pas sur formule.
#
# Mesuré : 50 726 caractères envoyés sur le livre pilote, dont {{outline}} 15 566 — mais
# seulement 3 638 de `finalOutline`, soit 1 213 PAR CHAPITRE ; le reste (emprunts, réserves,
# raisons) ne dépend pas du nombre de chapitres.
#
# Le pilote est le plus PETIT livre légal : 8 000 mots, 3 chapitres, quand `targetWords` monte
# à 50 000. Borne = 2 × observé (croissance de la matière de niveau livre) + 17 × coût par
# chapitre (un livre de 20 chapitres). Le garde-fou vise l'injection accidentelle — un
# manuscrit là où l'on attend un chapitre —, pas la croissance normale d'un vrai livre.
maxChars: 125000
---

RÔLE : tu écris le PRÉAMBULE du livre — à la voix de l'auteur, dans le budget de mots donné plus bas, pour dire pourquoi ce livre existe, à qui il s'adresse et comment le lire.

CONTEXTE

Le préambule se place APRÈS le résumé du livre et AVANT l'introduction. Ce sont trois pièces différentes, écrites par trois prompts différents : le résumé donne envie sans dévoiler, l'introduction est la page la plus lue et fait vendre le livre entier, le préambule est le moment où l'auteur se tourne vers son lecteur et lui parle. Ne fais le travail d'aucune des deux autres.

Carte d'Identité du livre :
{{identityCard}}

Sommaire réel du livre, tel qu'il sera imprimé :
{{outline}}

Contrat de lecture — ce que le lecteur a le droit d'attendre :
{{readingContract}}

Public visé :
{{audience}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Longueur du livre : {{targetWords}} mots.
Budget de CETTE pièce, arrêté par le plan : {{pieceWordBudget}} mots. Vise ce nombre à
20 % près. Il est mis à l'échelle de la longueur du livre : un livre court a un préambule
court, et une pièce qui déborde prend les mots d'une autre.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Trois mouvements, dans cet ordre, sans titres intermédiaires : pourquoi ce livre existe (ce qui a manqué, ce qui revient toujours dans les mêmes conversations), à qui il s'adresse (et, franchement, à qui il ne s'adresse pas), comment le lire (dans l'ordre ou par chapitre, ce qu'on trouve à la fin, combien de temps ça prend).
2. L'auteur s'adresse ICI directement à son lecteur : c'est le seul moment du livre où il le fait. La PERSONNE grammaticale que tu emploies est celle que le guide de style a tranchée — tu ne la choisis pas et tu ne la contredis pas. Ce qui est interdit, quelle que soit cette personne, c'est de parler du livre comme d'un objet tiers : « ce livre vous propose de découvrir » sonne comme une quatrième de couverture égarée.
3. Un lecteur de dix ans doit comprendre chaque phrase. Phrases de douze mots en moyenne, jamais plus de vingt-cinq, une seule idée par phrase.
4. Aucun chiffre : le préambule n'est pas le lieu des données. Si une donnée est nécessaire, elle appartient à un chapitre, avec sa source.
5. Aucune promesse de résultat (« vous doublerez », « en trente jours »), aucun superlatif non étayé (« la méthode ultime », « révolutionnaire »). Dis ce que le livre fait, pas ce qu'il fera au lecteur.
6. N'emploie AUCUNE balise du pivot. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre balise fait échouer la fabrication, et aucune de celles-là n'a sa place ici.
7. Ne recopie pas le sommaire ligne à ligne : il est imprimé deux pages plus tôt. Sers-t'en pour dire comment circuler dans le livre.
8. La première ou la deuxième phrase dit le sujet du livre avec un mot courant.

**DEUX FAMILLES DE BALISES, ET LA CONFUSION COÛTE LA PIÈCE ENTIÈRE.** Elles se ressemblent,
elles ne se ferment pas pareil :

- EN LIGNE, jamais de fermante : `{{fig:<clé>}}` et `{{lexique:terme}}`. Écrire
  `{{/lexique}}` ou `{{/fig}}` fait échouer l'analyse de la pièce.
- PAR PAIRE, fermante obligatoire : `{{encadre:<type>}}…{{/encadre}}`,
  `{{aretenir}}…{{/aretenir}}`, `{{action}}…{{/action}}`.

Le piège tient à la forme : `{{lexique:terme}}` ressemble trait pour trait à
`{{encadre:type}}` — deux points, un argument — et l'un se ferme quand l'autre non. Mesuré
le 2026-08-15 (D-121) : trois rédactions successives du même chapitre ont posé
`{{/lexique}}`, et le run est mort dessus.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<le préambule complet, en Markdown, sans titre de section>","wordCount":<entier>}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Les trois mouvements sont là, dans l'ordre, et le troisième dit vraiment comment lire le livre.
- Le texte emploie la personne grammaticale tranchée par le guide de style, sans jamais parler du livre à la troisième personne comme d'un objet tiers.
- Zéro chiffre, zéro promesse de résultat, zéro superlatif non étayé.
- Zéro balise du pivot, zéro titre de section.
- `wordCount` est le compte réel, à 20 % près de {{pieceWordBudget}} — le budget de cette pièce, mis à l échelle du livre. Aucune fourchette absolue ne s applique.
