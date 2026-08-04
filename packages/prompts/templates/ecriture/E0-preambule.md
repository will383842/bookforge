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
  - forbidden
selfChecks:
  - "Les trois questions sont traitées : pourquoi ce livre existe, à qui il s'adresse, comment le lire."
  - "Le texte est à la voix de l'auteur et ne parle jamais du livre à la troisième personne."
  - "Aucun chiffre, aucune promesse de résultat, aucun superlatif non étayé."
  - "Aucune balise du pivot n'est employée : le préambule est du texte courant."
  - "Le compte de mots annoncé est le compte réel, dans la fourchette demandée."
minChars: 1200
maxChars: 40000
---

RÔLE : tu écris le PRÉAMBULE du livre — une à deux pages, à la voix de l'auteur, qui disent pourquoi ce livre existe, à qui il s'adresse et comment le lire.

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

Longueur du livre : {{targetWords}} mots. Le préambule fait entre 300 et 600 mots.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Trois mouvements, dans cet ordre, sans titres intermédiaires : pourquoi ce livre existe (ce qui a manqué, ce qui revient toujours dans les mêmes conversations), à qui il s'adresse (et, franchement, à qui il ne s'adresse pas), comment le lire (dans l'ordre ou par chapitre, ce qu'on trouve à la fin, combien de temps ça prend).
2. Écris à la première personne, comme l'auteur. Jamais « ce livre vous propose de découvrir » : un préambule qui parle du livre à la troisième personne sonne comme une quatrième de couverture égarée.
3. Un lecteur de dix ans doit comprendre chaque phrase. Phrases de douze mots en moyenne, jamais plus de vingt-cinq, une seule idée par phrase.
4. Aucun chiffre : le préambule n'est pas le lieu des données. Si une donnée est nécessaire, elle appartient à un chapitre, avec sa source.
5. Aucune promesse de résultat (« vous doublerez », « en trente jours »), aucun superlatif non étayé (« la méthode ultime », « révolutionnaire »). Dis ce que le livre fait, pas ce qu'il fera au lecteur.
6. N'emploie AUCUNE balise du pivot. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre balise fait échouer la fabrication, et aucune de celles-là n'a sa place ici.
7. Ne recopie pas le sommaire ligne à ligne : il est imprimé deux pages plus tôt. Sers-t'en pour dire comment circuler dans le livre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<le préambule complet, en Markdown, sans titre de section>","wordCount":<entier>}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Les trois mouvements sont là, dans l'ordre, et le troisième dit vraiment comment lire le livre.
- Le texte est à la première personne, à la voix de l'auteur.
- Zéro chiffre, zéro promesse de résultat, zéro superlatif non étayé.
- Zéro balise du pivot, zéro titre de section.
- `wordCount` est le compte réel, entre 300 et 600.
