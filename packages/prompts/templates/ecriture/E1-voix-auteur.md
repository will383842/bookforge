---
key: E1-voix-auteur
phase: ecriture
model: opus
outputSchema: voiceGuideSchema
variables:
  - identityCard
  - persona
  - personaExcerpts
  - narrationProfile
  - audience
  - forbidden
selfChecks:
  - "Le guide est écrit à l'impératif, comme des consignes à un rédacteur, jamais comme un portrait de l'auteur."
  - "Le tutoiement ou le vouvoiement est tranché une fois pour toutes, et la personne narrative aussi."
  - "Chaque règle de style est vérifiable sur un paragraphe : aucune consigne du type « ton chaleureux »."
  - "Les mots bannis contiennent les tics de rédaction automatique repérés, pas seulement des jurons."
  - "Chaque exemple d'étalonnage part d'une phrase plausible et montre la même phrase à la voix de l'auteur."
minChars: 1400
maxChars: 13000
---

RÔLE : tu compiles un persona et un profil de narration en un GUIDE DE STYLE opérationnel, qui sera injecté tel quel dans tous les prompts d'écriture et de réécriture du livre.

CONTEXTE

Ce que tu produis n'est pas une description : c'est le mode d'emploi que d'autres modèles appliqueront sans te relire, chapitre après chapitre. Une consigne qu'on ne peut pas vérifier sur un paragraphe ne sert à rien. « Ton chaleureux et accessible » ne guide personne ; « commence chaque section par une situation vécue, jamais par une définition » guide tout le monde.

Carte d'Identité du livre :
{{identityCard}}

Persona de l'auteur — son identité, son parcours, ce qu'il défend :
{{persona}}

Extraits calibrés écrits à sa voix, ta seule preuve matérielle :
{{personaExcerpts}}

Profil de narration retenu pour ce livre — personne, adresse au lecteur, distance, place de l'humour, densité :
{{narrationProfile}}

Public visé :
{{audience}}

Interdits du moule, non négociables — recopie-les dans les mots bannis s'ils portent sur la langue :
{{forbidden}}

RÈGLES

1. Écris à l'impératif, à la deuxième personne du singulier, comme si tu parlais au rédacteur : « ouvre par », « coupe », « n'emploie jamais ». Aucun paragraphe descriptif sur l'auteur.
2. Tranche définitivement ce qui ne peut pas hésiter : tutoiement ou vouvoiement, personne narrative, temps dominant. Un livre qui alterne se voit à la troisième page, et aucune passe de réécriture ne rattrape ça proprement.
3. Toute règle doit être vérifiable sur un paragraphe pris au hasard. Si tu ne peux pas dire comment on constate qu'elle est respectée, reformule-la ou supprime-la.
4. Déduis les règles des EXTRAITS avant de les déduire du persona : ce qui est écrit prime sur ce qui est déclaré. Si les extraits contredisent le persona, suis les extraits et signale-le dans une règle.
5. Les mots bannis servent d'abord à éteindre les tics de la rédaction automatique : « il est important de noter », « dans un monde où », « plongeons ensemble », « n'hésitez pas à », « en conclusion », les triplets rhétoriques, les transitions creuses. Ajoute ceux que le moule interdit.
6. Rappelle dans le guide les trois interdits de fond du livre, car tout prompt d'écriture le recevra : aucun chiffre sans source, aucun superlatif non étayé, aucune promesse de résultat.
7. Rappelle aussi la lisibilité exigée : un lecteur de dix ans comprend chaque phrase, douze mots en moyenne, vingt-cinq au maximum, une idée par phrase, l'analogie du quotidien avant le mot exact.
8. Précise que les seules balises autorisées dans le texte du livre sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}`, et que toute autre balise fait échouer la fabrication.
9. Les exemples d'étalonnage se lisent en trois temps : une phrase banale telle qu'un modèle l'écrirait, la même à la voix de l'auteur, et la raison du changement en une ligne. Donne-en au moins trois.
10. Le guide entier tient en moins de 700 mots. Injecté dans une trentaine de prompts, chaque mot superflu dilue les consignes qui comptent.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"styleGuide":"<le guide complet, à l'impératif, prêt à être injecté>","address":"tutoiement|vouvoiement","person":"premiere-singulier|premiere-pluriel|deuxieme|troisieme|impersonnel","sentenceRules":["…"],"preferredWords":["…"],"bannedWords":["…"],"signatureMoves":["…"],"calibrationExamples":[{"before":"…","after":"…","reason":"…"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `styleGuide` est rédigé à l'impératif et se suffit à lui-même : un rédacteur qui n'a que ce texte sait écrire le livre.
- `address` et `person` sont tranchés, et le guide les répète explicitement.
- Chaque entrée de `sentenceRules` se vérifie sur un paragraphe, sans interprétation.
- `bannedWords` contient les tics de rédaction automatique ET les interdits de langue du moule.
- `calibrationExamples` compte au moins trois entrées, chacune avec sa raison.
- `styleGuide` fait moins de 700 mots.
