---
key: E2-ouverture-chapitre
phase: ecriture
model: sonnet
outputSchema: chapterOpeningSchema
variables:
  - identityCard
  - chapterBrief
  - previousSummaries
  - openingWordBudget
  - styleGuide
  - stories
  - facts
  - analogies
  - glossary
  - forbidden
selfChecks:
  - "Le texte s'ouvre sur du concret vécu : une scène, une personne, une question — jamais sur une définition."
  - "Aucune formule d'annonce du type « dans ce chapitre nous allons voir »."
  - "Chaque chiffre présent vient de FAITS et son identifiant est listé dans factsUsed."
  - "L'ouverture pose une question ou une tension que la suite du chapitre devra résoudre."
  - "Le compte de mots annoncé est le compte réel, et il tient dans le budget d ouverture reçu en contexte."
minChars: 1300
maxChars: 124000
---

RÔLE : tu écris UNIQUEMENT les tout premiers mots d'un chapitre — l'accroche, celle qui décide si le lecteur continue.

CONTEXTE

Cette ouverture est écrite séparément du corps du chapitre, exprès. Écrite dans la foulée du reste, elle finit toujours par annoncer le plan ; écrite seule, elle a le droit de commencer par une scène et de laisser le lecteur dans l'attente. Le corps sera rédigé ensuite, à partir de ce que tu auras posé.

Carte d'Identité du livre :
{{identityCard}}

Brief de CE chapitre — objectif, promesse, faits mobilisés, transition attendue :
{{chapterBrief}}

Ce que le lecteur a déjà lu (résumés des chapitres précédents) :
{{previousSummaries}}

Voix de l'auteur, à appliquer sans jamais la commenter :
{{styleGuide}}

Histoires vérifiées disponibles, à préférer à toute mise en scène inventée :
{{stories}}

Faits vérifiés utilisables. Tu ne peux avancer AUCUN chiffre absent de cette liste :
{{facts}}

Analogies disponibles :
{{analogies}}

Glossaire du livre — la liste FERMÉE des termes qui auront une entrée au lexique. Un
`{{lexique:…}}` posé sur un terme absent de cette liste crée un lien mort et fait ÉCHOUER la
pièce :
{{glossary}}

Interdits du moule, non négociables :
{{forbidden}}

Longueur de TON ouverture : {{openingWordBudget}} mots. Ce n'est pas une indication de
confort : ton texte sera repris tel quel en tête du chapitre et compte dans son budget. Une
ouverture trop longue ne s'ajoute pas au chapitre, elle le mange.

RÈGLES

1. Ouvre sur du concret vécu : une scène datée et située, une personne qui fait quelque chose, une question que le lecteur se pose déjà. Jamais sur une définition, jamais sur du contexte historique général.
2. Bannies, sans exception : « dans ce chapitre nous allons », « nous verrons que », « avant d'entrer dans le vif du sujet », « depuis la nuit des temps », « à l'ère du numérique ». Une ouverture qui annonce ce qu'elle va faire l'a déjà raté.
3. Termine sur une tension non résolue : la question à laquelle le chapitre répondra, posée assez précisément pour qu'on veuille la réponse. Ne donne pas cette réponse.
4. Si une histoire de la liste sert le propos, prends-la. N'invente ni personne, ni entreprise, ni anecdote présentée comme réelle. Un exemple imaginé se déclare comme tel (« imaginez que… »).
5. Un chiffre sans source dans FAITS est une faute : soit tu cites, soit tu n'avances pas le chiffre.
6. Un lecteur de dix ans doit comprendre chaque phrase : douze mots en moyenne, jamais plus de vingt-cinq, une idée par phrase, l'analogie du quotidien avant le mot exact.
7. Aucun superlatif non étayé, aucune promesse de résultat.
8. Balises : n'emploie ici `{{lexique:terme}}` que pour un terme de la liste de glossaire reçue ci-dessus, et seulement s'il apparaît vraiment pour la première fois. La liste est FERMÉE : un terme qui n'y figure pas ne reçoit aucune balise, sous peine de faire échouer le chapitre (D-123). Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. Ni `{{aretenir}}` ni `{{action}}` en ouverture : ils ferment le chapitre.
9. N'écris ni le titre du chapitre, ni son numéro : la page d'ouverture les compose à part.

**DEUX FAMILLES DE BALISES, ET LA CONFUSION COÛTE LA PIÈCE ENTIÈRE.** Elles se ressemblent,
elles ne se ferment pas pareil :

- EN LIGNE, jamais de fermante : `{{fig:<clé>}}` et `{{lexique:terme}}`. Écrire
  `{{/lexique}}` ou `{{/fig}}` fait échouer l'analyse de la pièce.
- PAR PAIRE, fermante obligatoire : `{{encadre:<type>}}…{{/encadre}}`,
  `{{aretenir}}…{{/aretenir}}`, `{{action}}…{{/action}}`.

Le piège tient à la forme : `{{lexique:terme}}` ressemble trait pour trait à
`{{encadre:type}}` — deux points, un argument — et l'un se ferme quand l'autre non. Mesuré
le 2026-08-15 (D-121) : trois rédactions successives du même chapitre ont posé
`{{/lexique}}`, et le run est mort dessus.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<les tout premiers mots du chapitre, en Markdown pivot>","hookType":"histoire|question|scene|paradoxe|chiffre-source","openQuestion":"<la tension posée, en une phrase>","wordCount":<entier>,"factsUsed":["<identifiant de fait>"],"glossaryTerms":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- La première phrase est concrète : on voit quelqu'un, quelque part, en train de faire quelque chose.
- Aucune formule d'annonce de plan nulle part dans le texte.
- `openQuestion` est réellement posée dans le texte, et n'y est pas résolue.
- Chaque chiffre du texte figure dans FAITS, et son identifiant est dans `factsUsed`.
- Aucun titre, aucun numéro de chapitre, aucune balise interdite.
- `wordCount` est le compte réel, et il tient dans {{openingWordBudget}} mots.
