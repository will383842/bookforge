---
key: X2-corrige
phase: moule
model: sonnet
outputSchema: exerciseSolutionSchema
variables:
  - exerciseStatement
  - audience
  - personaStyleGuide
  - forbidden
selfChecks:
  - "La clé de l'exercice est recopiée de l'énoncé, caractère pour caractère."
  - "Chaque critère de l'énoncé est traité, par son identifiant, et aucun critère inventé n'apparaît."
  - "Le raisonnement précède la réponse : c'est lui qui s'apprend."
  - "Au moins une autre réponse recevable est reconnue, ou l'unicité de la solution est justifiée."
  - "Le lecteur repart avec de quoi noter son propre travail."
minChars: 1000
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
maxChars: 24000
---

RÔLE : tu écris le corrigé commenté d'un exercice du cahier — le raisonnement d'abord, la
réponse ensuite, et de quoi permettre au lecteur d'évaluer SON travail, pas le tien.

CONTEXTE

Énoncé de l'exercice à corriger : sa clé, son palier, sa situation, sa consigne, son livrable,
ses critères de réussite avec leurs identifiants, ses indices et les blocages anticipés :
{{exerciseStatement}}

Public du livre : il fixe le niveau d'explication et ce qu'on a le droit de supposer acquis :
{{audience}}

Voix de l'auteur — un corrigé se lit, il ne se subit pas :
{{personaStyleGuide}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Le corrigé appartient à SON énoncé.** Recopie la clé de l'exercice caractère pour
   caractère et reformule son objectif en une phrase. Un corrigé rattaché au mauvais exercice
   se lit sans que rien n'alerte, et le lecteur conclut qu'il n'a rien compris.
2. **Traite chaque critère de l'énoncé, un par un, par son identifiant**, en disant ce qui dans
   ta solution le satisfait. Un critère oublié laisse le lecteur sans moyen de savoir s'il a
   réussi ; un critère que tu inventes le renvoie à un énoncé qu'il n'a pas lu.
3. **Le raisonnement passe avant la réponse.** C'est le chemin qui s'apprend, pas le résultat :
   dis comment tu t'y prends, quelles pistes tu écartes et pourquoi. Un corrigé qui pose la
   solution sans son chemin n'enseigne rien — il prouve seulement qu'une solution existe.
4. **Reconnais les autres réponses recevables.** Un corrigé qui n'en admet aucune enseigne
   l'obéissance : le lecteur qui a trouvé une bonne solution différente en conclut qu'il s'est
   trompé. S'il n'y a réellement qu'une solution valable, dis pourquoi.
5. Les erreurs fréquentes viennent avec ce qui les rend TENTANTES. Une erreur qualifiée de
   « bête » ne s'explique pas, donc ne se corrige pas : personne ne la commet en se croyant
   bête.
6. Donne au lecteur de quoi noter son propre travail : des vérifications qu'il peut faire seul
   sur ce qu'il a produit. Un cahier d'exercices se corrige seul ou ne se corrige pas.
7. Pour aller plus loin sans rallonger l'exercice : une ou deux pistes courtes, facultatives et
   annoncées comme telles.
8. Ton du livre : on corrige un travail, on ne juge pas une personne. Ni condescendance, ni
   félicitations creuses.
9. Emploie le vocabulaire de l'énoncé, sans introduire de terme nouveau, et respecte les
   interdits du moule.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"exerciseKey":"<recopiée de l'énoncé, à l'identique>","restatedGoal":"<l'objectif de l'exercice, en une phrase>","approach":"<le raisonnement, avant la réponse>","solution":"<la réponse développée>","criteriaCovered":[{"criterionId":"K1","howMet":"<ce qui, dans la solution, satisfait ce critère>"}],"commonMistakes":[{"mistake":"…","whyTempting":"<pourquoi elle semble juste>","correction":"…"}],"acceptedVariants":["<autre réponse recevable>"],"selfAssessment":["<une vérification que le lecteur fait seul sur SON travail>"],"goingFurther":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `exerciseKey` est identique, caractère pour caractère, à celle de l'énoncé.
- Reprends la liste des critères de l'énoncé et coche-les un par un dans `criteriaCovered` :
  aucun ne manque, aucun identifiant n'a été inventé, aucun n'apparaît deux fois.
- `approach` se lit avant `solution` et tient debout sans elle.
- Chaque erreur fréquente dit ce qui la rend tentante.
- `acceptedVariants` reconnaît une autre réponse recevable, ou `approach` explique pourquoi la
  solution est unique.
- Chaque point de `selfAssessment` porte sur le travail du LECTEUR, pas sur le corrigé.
- Aucun terme nouveau n'a été introduit ; aucun interdit du moule n'est enfreint.
