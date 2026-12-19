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
  - chapterStories
  - storyWordLimit
  - facts
  - analogies
  - glossary
  - forbidden
selfChecks:
  - "Le texte s'ouvre sur du concret : une scène courte ou une question que le lecteur se pose déjà."
  - "Avant le quatre-vingtième mot, le sujet du livre est nommé avec un mot courant, et l'on sait ce que ces pages apprennent à faire."
  - "Un inconnu qui n'a lu que cette ouverture peut dire de quoi parle le livre."
  - "Aucune formule d'annonce du type « dans ce chapitre nous allons voir »."
  - "Chaque chiffre présent vient de FAITS et son identifiant est listé dans factsUsed."
  - "L'ouverture se termine sur la question précise à laquelle le chapitre répond, sans cacher le sujet."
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

Histoires vérifiées réservées à CE chapitre, à préférer à toute mise en scène inventée :
{{chapterStories}}

Limite du livre : {{storyWordLimit}}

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

1. Ouvre sur du concret : une scène courte (trois phrases au plus) ou une question que le lecteur se pose déjà. Puis pose LE REPÈRE, avant le quatre-vingtième mot : une ou deux phrases en mots courants qui disent de quoi parle ce livre et ce que ces pages apprennent à faire. Le sujet y est nommé par le mot que le lecteur emploierait lui-même (le mot qu'il dirait à un ami, pas le nom du livre), jamais par le seul nom maison du livre. Le repère se glisse dans le récit : ce n'est ni un sommaire ni une annonce de plan. Le premier exemple vient de la vie courante.
2. Bannies, sans exception : « dans ce chapitre nous allons », « nous verrons que », « avant d'entrer dans le vif du sujet », « depuis la nuit des temps », « à l'ère du numérique ». Une ouverture qui annonce ce qu'elle va faire l'a déjà raté.
3. Termine sur la question précise à laquelle le chapitre répond. Le lecteur doit savoir ce qu'il va apprendre ; ce qu'il ignore encore, c'est comment. Ne cache jamais le sujet pour créer du suspense.
4. Si une histoire de la liste sert le propos, prends-la, en respectant la mention qui accompagne la liste. Pour la limite, si la limite est absente, n'invente aucun seuil et n'en parle pas dans le texte. Aucune personne, entreprise ou anecdote inventée n'est présentée comme réelle ; une scène imaginée est annoncée en quelques mots (« Imaginez… »), dans chaque chapitre où elle apparaît.
5. Un chiffre sans source dans FAITS est une faute : soit tu cites, soit tu n'avances pas le chiffre.
6. Un lecteur de dix ans doit comprendre chaque phrase : douze mots en moyenne, jamais plus de vingt-cinq, une idée par phrase, l'analogie du quotidien avant le mot exact.
7. Aucun superlatif non étayé, aucune promesse de résultat.
8. Balises : n'emploie ici `{{lexique:terme}}` que pour un terme de la liste de glossaire reçue ci-dessus, et seulement s'il apparaît vraiment pour la première fois. La liste est FERMÉE : un terme qui n'y figure pas ne reçoit aucune balise, sous peine de faire échouer le chapitre (D-123). Les seules balises existantes sont `{{fig:…}}`, `{{encadre:…}}…{{/encadre}}`, `{{aretenir}}…{{/aretenir}}`, `{{lexique:terme}}` et `{{action}}…{{/action}}` ; toute autre fait échouer la fabrication. Ni `{{aretenir}}` ni `{{action}}` en ouverture : ils ferment le chapitre.
9. N'écris ni le titre du chapitre, ni son numéro : la page d'ouverture les compose à part.
10. Test de la page ouverte au hasard : quelqu'un qui n'a rien lu avant comprend cette ouverture. Si elle s'appuie sur un point déjà vu, rappelle-le en une phrase, sans écrire « comme nous l'avons vu ».
11. Tout mot propre au livre est expliqué en quelques mots simples à sa première apparition ici, même s'il l'a déjà été dans un autre chapitre. Un seul mot maison au plus dans l'ouverture. Trois mots maison au plus dans tout le livre : ils viennent de A3 et on n'en crée aucun.
12. Aucun conseil pour tromper quelqu'un, ni peur ni urgence fabriquée ; le lecteur a une bonne raison de ne pas avoir encore agi, reconnais-la.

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

- La première phrase est concrète : une scène où l'on voit quelqu'un faire quelque chose, ou une question que le lecteur se pose déjà.
- Aucune formule d'annonce de plan nulle part dans le texte.
- `openQuestion` est réellement posée dans le texte, et n'y est pas résolue.
- Chaque chiffre du texte figure dans FAITS, et son identifiant est dans `factsUsed`.
- Aucun titre, aucun numéro de chapitre, aucune balise interdite.
- `wordCount` est le compte réel, et il tient dans {{openingWordBudget}} mots.
