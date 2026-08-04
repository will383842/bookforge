---
key: P3-variantes
phase: moule
model: sonnet
outputSchema: promptVariantsSchema
variables:
  - artifactCard
  - audience
  - benchTargets
  - forbidden
selfChecks:
  - "Chaque variante porte son texte COMPLET, copiable seul, jamais un renvoi à la version de base."
  - "Chaque variante déclare ses emplacements, et ils correspondent exactement à son texte."
  - "Deux variantes n'ont jamais le même texte ni la même situation d'emploi."
  - "Chaque variante dit ce qu'elle gagne ET ce qu'elle coûte."
  - "Aucun nom de modèle suivi d'un numéro de version dans les textes."
minChars: 1000
maxChars: 24000
---

RÔLE : tu écris les variantes d'un prompt du catalogue — des versions autonomes, chacune
meilleure que la version de base dans une situation précise, et chacune testable seule.

CONTEXTE

Fiche de l'artefact de base : son objectif, son texte, ses emplacements, ses critères de
réussite, ses limites :
{{artifactCard}}

Public du livre — une variante n'a de sens que si CE lecteur rencontre la situation qui
l'appelle :
{{audience}}

Familles d'exécuteurs sur lesquelles le banc d'essai testera ces variantes comme il teste la
version de base :
{{benchTargets}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Une variante porte son texte entier.** Pas « le même prompt, mais plus court » : le
   lecteur doit pouvoir la copier seule, et le banc d'essai doit pouvoir l'exécuter seule. Une
   variante décrite au lieu d'être écrite n'existe pas plus qu'un prompt jamais exécuté.
2. Deux variantes au minimum, cinq au plus. Une variante unique est une hésitation, pas un
   choix ; au-delà de cinq, le lecteur ne choisit plus, il subit un catalogue dans le
   catalogue.
3. Chaque variante déclare ses emplacements, et ils correspondent exactement à son texte : tout
   emplacement employé est déclaré, tout emplacement déclaré est employé. Les emplacements
   peuvent différer de ceux de la version de base — c'est même souvent le levier.
4. **Chaque variante dit ce qu'elle gagne ET ce qu'elle coûte.** Une variante sans contrepartie
   remplacerait purement et simplement la version de base ; si tu n'arrives pas à nommer sa
   contrepartie, c'est que la version de base est mal écrite — dis-le plutôt que d'inventer un
   inconvénient.
5. La situation d'emploi est concrète et distincte pour chaque variante : « quand l'entrée est
   très longue », « quand il faut une sortie qu'un tableur peut lire », « quand le lecteur ne
   dispose pas de la donnée chiffrée ». « Quand on veut un meilleur résultat » n'est pas une
   situation.
6. Deux variantes ne peuvent pas avoir le même texte, même à la ponctuation près : le banc
   d'essai paierait deux fois la même exécution et le livre gonflerait sans rien apporter.
7. Aucun nom de modèle suivi d'un numéro de version dans les textes : les variantes vieilliraient
   avec lui alors qu'elles restent bonnes.
8. Respecte les interdits du moule et le vocabulaire du livre dans chaque texte.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre — chaque texte est une chaîne, sauts de ligne échappés :

{"artifactKey":"<recopiée de la fiche, à l'identique>","variants":[{"variantKey":"<clé en minuscules avec tirets>","label":"…","whenToUse":"<la situation précise>","difference":"<ce qu'elle change, en une phrase>","tradeoff":"<ce qu'elle coûte>","promptText":"RÔLE : …\nCONTEXTE : …\nCONTRAINTES : …\nFORMAT DE SORTIE : …","slots":[{"name":"…","description":"…","example":"<valeur réelle>","required":true}]}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `artifactKey` est recopiée de la fiche, caractère pour caractère.
- Chaque `promptText` se suffit à lui-même : lu seul, sans la fiche, il reste exécutable.
- Pour chaque variante, compare les emplacements employés dans le texte et ceux déclarés : les
  deux listes sont identiques.
- Les clés de variantes sont distinctes, et aucun texte n'est identique à un autre.
- Chaque variante a une situation d'emploi différente des autres et une contrepartie nommée.
- Aucun texte ne contient de nom de modèle suivi d'un chiffre.
- Aucun interdit du moule n'est enfreint.
