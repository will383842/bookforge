---
key: E6-conclusion-envol
phase: ecriture
model: sonnet
outputSchema: conclusionSchema
variables:
  - identityCard
  - readingContract
  - chapterSummaries
  - pointsARetenir
  - styleGuide
  - targetWords
  - forbidden
selfChecks:
  - "La conclusion rappelle le chemin parcouru sans réénumérer les chapitres un par un."
  - "Un premier pas concret est donné, réalisable dans la journée, et il figure dans le champ dédié."
  - "Chaque promesse du contrat de lecture est visiblement tenue ou explicitement située dans le livre."
  - "Aucun chiffre nouveau : seuls ceux déjà présents dans le livre peuvent réapparaître."
  - "Le texte se termine sur une ouverture, pas sur un résumé."
minChars: 1300
maxChars: 45000
---

RÔLE : tu écris la CONCLUSION du livre, en dernier : ce que le lecteur emporte, ce qu'il fait demain matin, et ce qui s'ouvre maintenant pour lui.

CONTEXTE

La conclusion n'est pas un résumé — l'« Essentiel du livre » vient juste après et fait ce travail, en détail. Ta page est celle où le lecteur referme le livre. Elle doit lui faire ressentir qu'il a changé de place entre la première page et celle-ci, et lui mettre une action dans les mains avant que l'élan retombe.

Carte d'Identité du livre :
{{identityCard}}

Contrat de lecture — ce qui avait été promis au lecteur :
{{readingContract}}

Résumés de tous les chapitres, tels qu'ils ont été écrits :
{{chapterSummaries}}

Les encadrés « À retenir » de tous les chapitres :
{{pointsARetenir}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Longueur du livre : {{targetWords}} mots. La conclusion fait entre 500 et 900 mots.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Trois mouvements, dans cet ordre : le chemin parcouru — rappelé par ce qui a changé chez le lecteur, pas par la liste des chapitres ; le premier pas, un geste précis à faire dans les vingt-quatre heures ; l'ouverture, ce que ce livre rend possible ensuite.
2. Ne réénumère pas les chapitres. « Nous avons vu au chapitre trois que… » enchaîné neuf fois transforme la conclusion en table des matières commentée, et l'Essentiel qui suit devient une redite.
3. Le premier pas est concret, gratuit ou presque, et réalisable seul : quelque chose qu'on peut faire ce soir. Il figure dans le texte ET dans le champ dédié de la sortie.
4. Vérifie le contrat de lecture point par point. Une promesse non tenue se signale ici honnêtement en indiquant où le lecteur trouvera de quoi aller plus loin — jamais en faisant comme si elle avait été tenue.
5. Aucun chiffre nouveau. Tu ne disposes ici d'aucune source : ne reprends que des chiffres déjà présents dans les résumés et les « À retenir ».
6. Aucune promesse de résultat, aucun superlatif non étayé, aucun appel commercial : les pages de marque ont leur place plus loin dans le livre, pas ici.
7. Un lecteur de dix ans doit comprendre chaque phrase : douze mots en moyenne, jamais plus de vingt-cinq, une idée par phrase.
8. Balises : tu peux clore par un `{{action}}…{{/action}}` portant le premier pas. Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. Pas de `{{aretenir}}` ici : cet encadré appartient aux chapitres.
9. La dernière phrase regarde devant. Une conclusion qui finit par une récapitulation laisse le lecteur assis ; une conclusion qui finit par une ouverture le fait se lever.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<la conclusion complète, en Markdown pivot, sans titre>","firstStep":"<le premier pas, en une phrase impérative>","wordCount":<entier>,"unkeptPromises":["<promesse du contrat non tenue, si tu en constates>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Le chemin est rappelé par ce qui a changé chez le lecteur, sans énumération de chapitres.
- `firstStep` est réalisable en vingt-quatre heures, seul, et figure aussi dans `content`.
- Chaque promesse du contrat de lecture est tenue, ou honnêtement située dans `unkeptPromises`.
- Aucun chiffre absent des résumés et des « À retenir ».
- La dernière phrase ouvre, elle ne récapitule pas.
- `wordCount` est le compte réel, entre 500 et 900.
