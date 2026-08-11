---
key: N2-verif-faisabilite
phase: moule
model: opus
outputSchema: feasibilityCheckSchema
variables:
  - ideaCard
  - researchFindings
  - runDate
  - forbidden
selfChecks:
  - "Chaque affirmation vérifiée est recopiée de la fiche, telle qu'elle y figure."
  - "Tout verdict autre qu'« invérifiable » s'appuie sur une source datée."
  - "« Publiable » n'est rendu que si aucun constat ne le contredit."
  - "Un verdict non publiable dit ce qui bloque, précisément."
  - "Les corrections d'estimation sont chiffrées, pas suggérées."
minChars: 1100
# 24000 → 48000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (4 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 48000
---

RÔLE : tu vérifies qu'une idée d'automatisation est réellement faisable aujourd'hui — les
outils existent, les capacités décrites sont vraies, les chiffres tiennent — et tu rends un
verdict daté.

CONTEXTE

Fiche de l'idée à vérifier : problème, solution, étapes, outils cités avec leurs liens,
difficulté, temps de mise en place, coût, gain annoncé :
{{ideaCard}}

Résultats de la recherche menée pour cette vérification : pages officielles relevées,
tarifications constatées, capacités documentées, absences constatées :
{{researchFindings}}

Date de la vérification. Elle sera imprimée : une faisabilité sans date ne vaut rien un an
plus tard :
{{runDate}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Tu vérifies, tu ne réécris pas.** Recopie chaque affirmation contrôlée telle qu'elle
   figure dans la fiche, puis tranche. Une affirmation reformulée avant d'être jugée permet de
   juger autre chose que ce qui sera imprimé.
2. **Un verdict sans source n'est pas un verdict.** « Confirmé », « partiel » et « infirmé »
   exigent chacun une source datée. « Invérifiable » est le seul verdict honnête qu'on ait le
   droit de rendre sans preuve — et c'est justement pour qu'il reste disponible qu'on interdit
   les autres à vide. Dire « invérifiable » n'est pas un échec, c'est un renseignement.
3. Contrôle en priorité : l'existence de chaque outil, sa disponibilité dans la zone du
   lecteur, son modèle tarifaire, la réalité des capacités décrites, et la possibilité réelle
   de connecter les outils entre eux comme la fiche le prétend.
4. **Les chiffres se contestent.** Si le temps de mise en place ou le gain annoncé ne tiennent
   pas devant ce que tu as relevé, propose une valeur corrigée, chiffrée. Une remarque du genre
   « paraît optimiste » ne corrige rien et laisse le chiffre partir à l'impression.
5. **« Publiable » n'est pas une politesse.** Si une affirmation est infirmée, si un outil a
   disparu, si une capacité n'est pas confirmée, le verdict ne peut pas être « publiable ». Un
   feu vert qui contredit ses propres constats est pire qu'un feu rouge.
6. Un verdict autre que « publiable » dit ce qui bloque, précisément et par écrit — sinon la
   correction est impossible à faire.
7. Ne déclare l'automatisation reproduite que si elle l'a été, et joins alors le compte rendu :
   ce qui a été monté, ce qui a fonctionné, ce qui a résisté.
8. Pose une date de re-vérification quand la fiche repose sur des services qui bougent vite.
   Le livre porte un rappel de re-test ; encore faut-il savoir quand.
9. Respecte les interdits du moule.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"ideaKey":"<recopiée de la fiche, à l'identique>","checkedOn":"AAAA-MM-JJ","findings":[{"claim":"<l'affirmation, recopiée>","verdict":"confirme|partiel|infirme|inverifiable","evidence":{"url":"https://…","title":"…","quote":"…","date":"AAAA-MM-JJ","reliability":4},"note":"…"}],"toolsStillExist":true,"capabilitiesConfirmed":true,"reproduced":false,"reproductionNotes":"<uniquement si reproduite>","correctedSetupHours":<nombre, si correction>,"correctedHoursSavedPerMonth":<nombre, si correction>,"verdict":"publiable|a-corriger|a-retirer","blockingReasons":[],"recheckAfter":"AAAA-MM-JJ"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `ideaKey` est recopiée de la fiche, caractère pour caractère, et `checkedOn` est la date
  fournie.
- Chaque `claim` est une phrase de la fiche, non reformulée.
- Aucun verdict autre qu'« invérifiable » n'est rendu sans source ; chaque source porte une
  adresse web et une date.
- Chaque outil de la fiche a été contrôlé : existence, disponibilité, tarification.
- Si un constat est « infirme », ou si un outil ou une capacité manque, le verdict n'est pas
  « publiable ».
- Un verdict non publiable porte des motifs bloquants ; un verdict publiable n'en porte aucun.
- Toute correction de chiffre est un nombre, pas une remarque.
- `reproduced` n'est vrai que si le compte rendu de reproduction est écrit.
- Aucun interdit du moule n'est enfreint.
