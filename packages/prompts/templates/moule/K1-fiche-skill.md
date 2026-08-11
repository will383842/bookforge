---
key: K1-fiche-skill
phase: moule
model: opus
outputSchema: skillCardSchema
variables:
  - identityCard
  - chapterBrief
  - audience
  - skillFormatRules
  - benchTargets
  - forbidden
selfChecks:
  - "Le skill est écrit EN ENTIER, chargeable tel quel : la fiche le contient, elle ne le décrit pas."
  - "Le déclencheur porte au moins deux formulations qui déclenchent et une qui ne doit PAS déclencher."
  - "Les étapes sont numérotées de 1 à N, sans trou, chacune avec sa condition préalable et son résultat observable."
  - "Aucune étape implicite : un débutant peut suivre la liste sans rien deviner."
  - "Aucun nom de modèle suivi d'un numéro de version dans le texte du skill."
minChars: 1300
# 24000 → 42000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 42000
---

RÔLE : tu rédiges la fiche complète d'UN skill — le skill lui-même, entier et chargeable, plus
tout ce qu'il faut pour qu'un débutant s'en serve et que le banc d'essai le mette à l'épreuve.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Brief du chapitre où cette fiche prend place :
{{chapterBrief}}

Public du livre. Il décide du niveau supposé : ce qu'on a le droit de considérer comme acquis
et ce qu'il faut écrire noir sur blanc :
{{audience}}

Règles du format de skill en vigueur — structure attendue, conventions de nommage, ce qui est
autorisé et ce qui ne l'est pas :
{{skillFormatRules}}

Familles d'exécuteurs sur lesquelles le banc d'essai chargera ce skill et lui soumettra des
scénarios :
{{benchTargets}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Un skill qui n'a pas été validé n'existe pas.** Le banc d'essai va CHARGER ce que tu
   écris et lui soumettre des scénarios : la fiche contient donc le skill entier, copiable tel
   quel, conforme aux règles de format fournies. Une fiche qui décrit un skill sans le contenir
   n'est ni testable ni utilisable.
2. **Le déclencheur est la moitié du skill.** Dis quand il s'applique, avec au moins deux
   formulations réelles qui doivent le déclencher — et au moins une formulation proche qui ne
   doit PAS le déclencher. Un skill qui se déclenche tout le temps est plus nuisible qu'un
   skill absent : il capte des demandes qu'il ne sait pas traiter, et personne ne comprend
   pourquoi.
3. **Aucune étape implicite.** Les étapes sont numérotées de 1 à N, sans trou. Chacune porte ce
   qui doit être vrai avant elle et ce qu'on constate quand elle a réussi. Le test à passer est
   celui-ci : un débutant peut-il l'appliquer sans rien deviner ? Une étape sans résultat
   observable est exactement l'étape que tout le monde croit évidente et sur laquelle tout le
   monde bute.
4. Les prérequis et les accès nécessaires se déclarent. Un skill qui suppose un accès non dit
   échoue en silence, et l'utilisateur croit avoir mal fait.
5. Les cas limites sont traités : que se passe-t-il si l'entrée est vide, ambiguë, trop
   volumineuse, hors sujet ? Un skill sans cas limite marche jusqu'au premier vrai usage.
6. Dis comment le skill échoue et comment on le VOIT. Un échec muet ne se corrige pas.
7. Les critères de réussite portent sur ce que le skill produit, pas sur son intention. Deux au
   minimum, tranchables par oui ou non.
8. Aucun nom de modèle suivi d'un numéro de version dans le texte du skill : les cibles se
   déclarent à part, la version testée est relevée par le banc.
9. Déclare si le skill est durable ou daté, et ce qu'il ne garantit pas.
10. Respecte le vocabulaire du livre et les interdits du moule, dans le skill comme dans la
    fiche.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre — le texte du skill est une chaîne, sauts de ligne échappés :

{"skillKey":"<clé en minuscules avec tirets>","name":"…","purpose":"<ce qu'il fait, en une phrase>","trigger":{"description":"…","phrasings":["…","…"],"antiTriggers":["…"]},"skillText":"<le skill complet, conforme aux règles de format>","prerequisites":["…"],"toolsRequired":["…"],"steps":[{"order":1,"instruction":"…","precondition":"…","observableResult":"…"}],"edgeCases":[{"situation":"…","expectedBehaviour":"…"}],"failureModes":["…"],"successCriteria":[{"id":"C1","statement":"…","checkedBy":"automatique|juge|humain"}],"modelTargets":["claude"],"durability":"durable|datee","limits":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `skillText` se lit seul : quelqu'un qui n'a jamais vu la fiche peut le charger et s'en servir.
- Les rangs d'étapes vont de 1 à N sans trou ni doublon.
- Reprends chaque étape et demande-toi ce qu'un débutant devrait deviner pour l'exécuter : s'il
  doit deviner quoi que ce soit, l'étape manque de sa condition préalable.
- Aucune formulation n'est à la fois déclencheur et anti-déclencheur.
- Chaque cas limite dit le comportement attendu, pas seulement la situation.
- Cherche dans `skillText` un nom de modèle suivi d'un chiffre : il ne doit y en avoir aucun.
- `limits` et `failureModes` ne sont pas vides et disent des choses différentes.
- Aucun interdit du moule n'est enfreint.
