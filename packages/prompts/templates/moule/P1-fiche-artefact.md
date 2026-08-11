---
key: P1-fiche-artefact
phase: moule
model: opus
outputSchema: promptArtifactCardSchema
variables:
  - identityCard
  - chapterBrief
  - audience
  - glossary
  - benchTargets
  - forbidden
selfChecks:
  - "Le prompt porte son rôle, son contexte, ses contraintes et son format de sortie : c'est un artefact d'ingénierie, pas une phrase."
  - "Chaque emplacement employé dans le prompt est déclaré, et chaque emplacement déclaré est employé."
  - "Chaque emplacement porte une valeur d'exemple réelle, du bon format."
  - "Aucun nom de modèle suivi d'un numéro de version n'apparaît dans le texte du prompt."
  - "Les critères de réussite portent sur la SORTIE obtenue et se tranchent par oui ou non."
  - "Aucune sortie d'exemple n'est écrite : les exemples du livre viennent du banc d'essai."
minChars: 1300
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
# 24000 → 42000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 42000
---

RÔLE : tu rédiges la fiche complète d'UN prompt du catalogue — un artefact que le lecteur
copie, colle, remplit et exécute, et dont le banc d'essai pourra prouver qu'il fonctionne.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Brief du chapitre où cette fiche prend place — il fixe le cas d'usage que le prompt doit
servir :
{{chapterBrief}}

Public du livre. Il décide du niveau de vocabulaire du prompt ET de ce qu'il faut expliquer
au lecteur avant qu'il ne s'en serve :
{{audience}}

Glossaire imposé du livre : un concept a un seul nom, dans les fiches comme dans le texte :
{{glossary}}

Familles d'exécuteurs sur lesquelles le banc d'essai testera cet artefact :
{{benchTargets}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Un prompt qui n'a pas été exécuté n'existe pas.** Tout ce que tu écris ici sera
   réellement lancé sur les exécuteurs indiqués, et un juge notera les SORTIES obtenues. Écris
   donc un artefact exécutable, pas la description d'un artefact.
2. Le prompt porte les quatre pièces de l'ingénierie de prompt : le rôle assigné, le contexte
   dont le modèle a besoin, les contraintes et interdits, le format de sortie exact. Un prompt
   sans format de sortie rend un texte différent à chaque exécution, et rien n'est alors
   testable.
3. **Les emplacements à remplir se notent par une paire d'accolades doubles encadrant leur
   nom** — la même notation que les variables du présent gabarit. Chaque emplacement employé
   dans le prompt est déclaré dans `slots`, et réciproquement : un emplacement non déclaré
   partira tel quel au modèle et le lecteur croira à une formule magique ; un emplacement
   déclaré et jamais employé lui fera remplir un champ inutile.
4. Chaque emplacement porte une valeur d'exemple RÉELLE et du bon format — pas
   « votre sujet », mais une valeur qu'on pourrait injecter telle quelle. C'est elle qui
   montre au lecteur ce qu'on attend de lui, et c'est d'elle que partiront les cas de test.
5. **Aucun nom de modèle suivi d'un numéro de version dans le texte du prompt.** Un prompt qui
   s'ouvre sur le nom d'une version précise périme le jour de la sortie suivante, alors que le
   prompt, lui, reste bon. Les cibles se déclarent dans `modelTargets` ; la version réellement
   testée est relevée par le banc et affichée à côté de la fiche.
6. Les critères de réussite portent sur la sortie, jamais sur le prompt : « la sortie tient en
   cinq puces », « chaque puce commence par un verbe », « aucune donnée chiffrée n'est
   inventée ». Deux au minimum, chacun tranchable par oui ou non. « La sortie est de bonne
   qualité » n'est pas un critère, c'est un vœu.
7. **N'écris AUCUNE sortie d'exemple.** Les exemples montrés dans le livre sont de vraies
   sorties, produites par l'exécution réelle. Une sortie plausible que tu rédigerais ici
   deviendrait indiscernable d'une sortie obtenue, et toute la promesse du livre tomberait.
8. Dis à quoi le prompt ne sert pas et ce qu'il ne garantit pas. Un catalogue sans
   contre-indications se retourne contre son lecteur au premier cas limite.
9. Déclare si l'artefact est durable ou daté. Un livre de prompts vieillit ; le lecteur a le
   droit de savoir quelles pages vieilliront en premier.
10. Respecte le glossaire du livre et les interdits du moule dans le texte du prompt comme
    dans la fiche.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre — le texte du prompt est une chaîne, sauts de ligne échappés :

{"artifactKey":"<clé en minuscules avec tirets>","title":"…","objective":"<ce que le prompt fait, en une phrase>","useCase":"…","notFor":["…"],"promptText":"RÔLE : …\nCONTEXTE : …\nCONTRAINTES : …\nFORMAT DE SORTIE : …","slots":[{"name":"<nom en lettres, chiffres et soulignés>","description":"…","example":"<valeur réelle>","required":true}],"outputContract":"…","successCriteria":[{"id":"C1","statement":"…","checkedBy":"automatique|juge|humain"}],"modelTargets":["claude","chatgpt","gemini"],"durability":"durable|datee","limits":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Relis `promptText` : rôle, contexte, contraintes et format de sortie y sont, nommément.
- Liste les emplacements réellement présents dans `promptText` et compare-les un à un à
  `slots` : les deux listes sont identiques, sans nom en double.
- Chaque `example` est une valeur qu'on pourrait injecter telle quelle, pas une consigne.
- Cherche dans `promptText` un nom de modèle suivi d'un chiffre : il ne doit y en avoir aucun.
- Chaque critère de réussite se tranche par oui ou non sur la sortie obtenue, et ils sont au
  moins deux, aux identifiants distincts.
- Aucune sortie d'exemple n'a été écrite nulle part dans la fiche.
- `notFor` et `limits` ne sont pas vides et disent des choses différentes.
- Les termes du glossaire sont orthographiés comme dans le glossaire ; aucun interdit du moule
  n'est enfreint.
