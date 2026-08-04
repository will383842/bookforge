---
key: P4-erreurs-classiques
phase: moule
model: sonnet
outputSchema: promptPitfallsSchema
variables:
  - artifactCard
  - benchResults
  - audience
  - forbidden
selfChecks:
  - "Chaque erreur part d'un SYMPTÔME observable par le lecteur, pas d'un conseil général."
  - "Chaque erreur porte un exemple fautif et le même exemple corrigé, réellement différents."
  - "Les erreurs constatées au banc d'essai sont reprises en priorité, avant les erreurs prévisibles."
  - "Aucune erreur inventée pour remplir la page."
  - "Chaque correction est un geste, pas une intention."
minChars: 1000
maxChars: 24000
---

RÔLE : tu écris la page « erreurs classiques » d'un prompt du catalogue — celle que le lecteur
ouvrira quand la sortie ne ressemblera pas à ce qu'on lui a promis.

CONTEXTE

Fiche de l'artefact : son objectif, son texte, ses emplacements, ses critères de réussite, ses
limites :
{{artifactCard}}

Ce que le banc d'essai a réellement observé en exécutant ce prompt : sorties ratées, écarts de
format, critères non satisfaits, itérations qu'il a fallu pour y arriver. C'est ta source la
plus solide :
{{benchResults}}

Public du livre — les erreurs de ce lecteur-là, pas celles d'un ingénieur en prompt :
{{audience}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Une erreur se reconnaît par son symptôme.** Pars de ce que le lecteur OBSERVE — « la
   sortie part en dissertation », « les puces se transforment en paragraphes », « le modèle
   invente un chiffre » — et non de ce qu'il a mal fait. Au moment où il ouvre cette page, il
   ne sait pas encore ce qu'il a mal fait : c'est justement pour ça qu'il l'ouvre.
2. **Ce que le banc d'essai a constaté passe avant ce que tu peux prévoir.** Les échecs réels
   sont dans le contexte fourni ; ils sont la matière première de cette page. Les erreurs
   simplement prévisibles viennent après, et seulement si elles sont plausibles pour ce public.
3. Chaque erreur porte un exemple fautif et LE MÊME exemple corrigé. La paire avant/après vaut
   mieux que dix adjectifs — et deux exemples identiques trahissent une erreur inventée pour
   remplir la page.
4. La cause explique pourquoi le modèle réagit ainsi. Sans cause, le lecteur applique la
   correction sans comprendre et refait l'erreur ailleurs.
5. La correction est un GESTE : ce qu'on écrit, où, à la place de quoi. « Soyez plus précis »
   n'est pas une correction, c'est un reproche.
6. Trois erreurs au minimum, huit au plus. En dessous, la page est un remplissage ; au-dessus,
   elle devient un traité que personne ne lit en situation d'urgence.
7. La gravité est honnête : bloquante veut dire que la sortie est inutilisable, pas qu'elle est
   perfectible.
8. N'invente aucune erreur pour atteindre le compte. S'il n'y a que trois erreurs réelles, il y
   a trois erreurs.
9. Respecte les interdits du moule et le vocabulaire du livre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"artifactKey":"<recopiée de la fiche, à l'identique>","pitfalls":[{"id":"E1","symptom":"<ce que le lecteur observe>","cause":"<pourquoi le modèle réagit ainsi>","wrongExample":"<le geste fautif, tel qu'on l'écrit>","fixedExample":"<le même geste corrigé>","fix":"<la correction, en geste>","severity":"mineure|importante|bloquante"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `artifactKey` est recopiée de la fiche, caractère pour caractère.
- Chaque `symptom` décrit une observation, jamais une faute du lecteur.
- Chaque erreur constatée au banc d'essai figure dans la liste ; aucune n'a été écartée parce
  qu'elle gênait.
- Pour chaque erreur, `wrongExample` et `fixedExample` sont réellement différents et portent
  sur la même chose.
- Chaque `fix` dit quoi écrire, où : c'est applicable sans interprétation.
- Les identifiants sont distincts ; le compte est entre trois et huit ; aucune erreur n'a été
  ajoutée pour faire nombre.
- Aucun interdit du moule n'est enfreint.
