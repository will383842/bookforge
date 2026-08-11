---
key: X1-exercice
phase: moule
model: sonnet
outputSchema: exerciseStatementSchema
variables:
  - identityCard
  - chapterBrief
  - audience
  - bible
  - previousExercises
  - forbidden
selfChecks:
  - "L'énoncé se comprend sans relire le chapitre, et le livrable attendu est nommé."
  - "Chaque critère de réussite se tranche par oui ou non sur le travail rendu."
  - "Les prérequis nomment des exercices déjà posés, jamais celui-ci ni un exercice à venir."
  - "Les indices vont du plus discret au plus explicite, et aucun ne donne la réponse."
  - "La durée annoncée correspond au travail réellement demandé."
minChars: 1200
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
# 24000 → 49000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 49000
---

RÔLE : tu écris l'énoncé d'UN exercice du cahier — une tâche que le lecteur fait vraiment, à
sa place dans une progression, et dont il saura seul s'il l'a réussie.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Brief du chapitre auquel cet exercice se rattache — l'exercice fait pratiquer ce que le
chapitre vient d'expliquer, rien d'autre :
{{chapterBrief}}

Public du livre : il fixe le niveau de départ, le vocabulaire et ce qu'on a le droit de
supposer acquis :
{{audience}}

Bible du livre : vocabulaire imposé, exemples fil rouge, règles de style. L'exercice emploie
les mêmes mots que le texte :
{{bible}}

Exercices déjà posés, avec leurs clés et leurs paliers. C'est eux qui définissent où en est le
lecteur et ce que celui-ci peut supposer acquis :
{{previousExercises}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Un exercice se fait, il ne se lit pas.** Le lecteur doit produire quelque chose : un
   texte, une liste, un calcul, un plan, une décision argumentée. Nomme ce livrable — sans lui,
   il n'y a rien à corriger et le corrigé sera hors sujet.
2. L'énoncé pose une situation concrète, puis la consigne. Le lecteur doit pouvoir s'y mettre
   sans relire le chapitre : s'il doit y retourner pour comprendre ce qu'on lui demande, ce
   n'est pas de la révision, c'est un obstacle.
3. **La progression est explicite.** Le palier situe l'exercice dans la difficulté ; les
   prérequis nomment les exercices dont celui-ci suppose l'acquis, choisis parmi ceux déjà
   posés. Jamais lui-même, jamais un exercice à venir : un cahier dont les prérequis pointent
   vers l'avant est impossible à suivre.
4. **Chaque critère de réussite se tranche par oui ou non** sur le travail rendu : « la liste
   compte entre cinq et huit lignes », « chaque ligne nomme un responsable ». Deux au minimum —
   un critère unique se satisfait par accident. Dis pour chacun si le lecteur peut le vérifier
   seul : c'est ce qui rend le cahier utilisable sans professeur.
5. Les indices vont par paliers, du plus discret au plus explicite, et aucun ne donne la
   réponse. Un indice unique est soit inutile, soit le corrigé déguisé.
6. La durée annoncée correspond au travail réellement demandé, matériel compris. Une durée
   sous-estimée fait abandonner ; une durée gonflée fait sauter l'exercice.
7. Anticipe où le lecteur va coincer. Ce que tu écris là évitera au corrigé d'être une
   découverte désagréable.
8. Emploie le vocabulaire de la bible, sans introduire de terme nouveau : un exercice n'est pas
   le lieu pour apprendre un mot.
9. Respecte les interdits du moule.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"exerciseKey":"<clé en minuscules avec tirets>","level":<1 à 5>,"title":"…","context":"<la situation posée>","statement":"<la consigne>","deliverable":"<ce que le lecteur produit>","estimatedMinutes":<entier>,"prerequisiteKeys":["<clé d'un exercice déjà posé>"],"materials":["…"],"criteria":[{"id":"K1","statement":"…","selfCheckable":true}],"hints":[{"order":1,"text":"…"}],"commonBlockers":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Lis l'énoncé comme si tu n'avais pas lu le chapitre : la consigne reste exécutable.
- `deliverable` nomme une chose produite, pas une compréhension.
- Chaque critère se tranche par oui ou non sur le travail rendu ; les identifiants sont
  distincts et il y en a au moins deux.
- Aucune clé de prérequis n'est celle de cet exercice, et toutes figurent parmi les exercices
  déjà posés.
- Les rangs d'indices sont distincts, l'ordre va du plus discret au plus explicite, et le
  dernier ne donne toujours pas la réponse.
- La durée annoncée tient devant le livrable demandé.
- Aucun terme absent de la bible n'a été introduit ; aucun interdit du moule n'est enfreint.
