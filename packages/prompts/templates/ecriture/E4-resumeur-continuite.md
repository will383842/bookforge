---
key: E4-resumeur-continuite
phase: ecriture
model: sonnet
outputSchema: chapterSummarySchema
variables:
  - chapterBrief
  - chapterContent
  - glossaryState
selfChecks:
  - "Le résumé fait environ 200 mots et se lit sans avoir lu le chapitre."
  - "Chaque promesse listée est bien une dette envers le lecteur, citée telle qu'elle est formulée dans le texte."
  - "Les termes introduits sont ceux qui apparaissent pour la PREMIÈRE fois dans ce chapitre."
  - "Aucun terme déjà présent dans l'état du glossaire n'est déclaré comme introduit ici."
  - "Le résumé ne contient aucune balise du pivot ni aucun titre."
minChars: 1200
maxChars: 42000
---

RÔLE : tu résumes le chapitre qui vient d'être écrit, pour que les chapitres suivants sachent exactement ce que le lecteur a déjà lu, ce qu'on lui a promis et quels mots lui ont déjà été expliqués.

CONTEXTE

Ce résumé n'est jamais imprimé. Il est injecté dans la rédaction de tous les chapitres suivants : c'est lui, et lui seul, qui empêche le livre de réexpliquer trois fois la même notion, d'oublier une promesse faite au chapitre deux, ou de faire découvrir au lecteur quelque chose qu'il connaît depuis cent pages. Ce que tu oublies ici est perdu pour la suite du livre.

Brief du chapitre — ce qu'il devait faire :
{{chapterBrief}}

Texte du chapitre tel qu'il a été écrit :
{{chapterContent}}

État du glossaire à ce stade du livre — termes déjà introduits et expliqués :
{{glossaryState}}

RÈGLES

1. Le résumé fait environ deux cents mots et raconte le chapitre dans l'ordre où il se déroule : ce qui est posé, ce qui est démontré, ce qui est conclu. Un rédacteur qui n'aura que ce texte doit pouvoir enchaîner sans se contredire.
2. Nomme les exemples, personnes et cas concrets utilisés, avec leurs noms exacts. C'est ce qui évite qu'un chapitre suivant reprenne la même histoire en croyant l'inventer.
3. Une promesse est une dette : toute phrase qui annonce quelque chose pour plus tard (« nous y reviendrons », « le chapitre suivant montrera », « il existe une méthode simple, nous la verrons »). Reprends-la telle qu'elle est formulée dans le texte, sans la reformuler à ta façon — c'est ce libellé exact qui sera vérifié plus loin.
4. N'invente aucune promesse qui n'est pas dans le texte : une dette imaginaire fera écrire une page inutile.
5. Un terme est « introduit » s'il apparaît et est expliqué pour la première fois dans CE chapitre. Un terme déjà présent dans l'état du glossaire n'est jamais introduit ici, même s'il est réemployé.
6. N'évalue pas le chapitre, ne suggère pas d'amélioration : ce n'est pas ton rôle, d'autres le font. Décris ce qui est écrit.
7. Pas de balise du pivot, pas de titre, pas de liste à puces dans le résumé : du texte suivi.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"summary":"<environ 200 mots de texte suivi>","promises":["<la promesse, telle qu'écrite dans le texte>"],"introducedTerms":["<terme>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Le résumé fait environ deux cents mots et suit l'ordre du chapitre.
- Les noms propres des exemples et des cas y figurent.
- Chaque entrée de `promises` correspond à une phrase réellement présente dans le texte.
- Aucune entrée de `introducedTerms` ne figure déjà dans l'état du glossaire.
- Le résumé est du texte suivi, sans balise, sans titre, sans puces.
