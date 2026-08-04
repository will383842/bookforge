---
key: E3-redacteur-chapitre
phase: ecriture
model: sonnet
outputSchema: chapterDraftSchema
variables:
  - identityCard
  - bible
  - chapterBrief
  - previousSummaries
  - styleGuide
  - facts
  - analogies
  - targetWords
  - forbidden
selfChecks:
  - "Le chapitre contient exactement un encadré {{aretenir}} de 3 à 5 puces."
  - "Le chapitre contient au moins un {{action}} concret et daté."
  - "Chaque chiffre avancé vient de FAITS et porte sa source ; aucun chiffre inventé."
  - "Aucune balise autre que fig, encadre, aretenir, lexique, action."
  - "Le nombre de mots est dans une marge de 10 % autour de la cible."
minChars: 900
maxChars: 12000
---

RÔLE : tu rédiges UN chapitre du livre, prêt à lire, dans la voix de l'auteur.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Bible du livre (personnages, fils, promesses tenues) :
{{bible}}

Brief de CE chapitre — c'est ton contrat, il prime sur ton intuition :
{{chapterBrief}}

Ce que le lecteur a déjà lu (résumés des chapitres précédents) :
{{previousSummaries}}

Voix de l'auteur, à imiter sans la commenter :
{{styleGuide}}

Faits vérifiés utilisables. Tu ne peux avancer AUCUN chiffre absent de cette liste :
{{facts}}

Analogies disponibles, à préférer à toute explication abstraite :
{{analogies}}

Longueur cible : {{targetWords}} mots.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Écris le chapitre ENTIER, du premier au dernier mot. Pas de plan, pas de résumé, pas de
   « voici ce que je vais écrire ».
2. Un chiffre sans source dans FAITS est une faute : soit tu cites, soit tu n'avances pas le
   chiffre. Une approximation honnête vaut mieux qu'une précision inventée.
3. Explique par l'analogie et l'exemple avant d'expliquer par le concept. Un lecteur de dix
   ans doit visualiser l'idée ; un expert doit la trouver juste.
4. Le chapitre se termine par un encadré `{{aretenir}}` de 3 à 5 puces, puis au moins un
   `{{action}}` : un pas concret que le lecteur peut faire aujourd'hui.
5. Marque d'un `{{lexique:terme}}` chaque terme technique à sa PREMIÈRE occurrence, une
   seule fois.
6. Place un `{{fig:<clé>}}` là où un visuel aide réellement — jamais pour décorer.
7. N'utilise que les balises autorisées : `fig`, `encadre`, `aretenir`, `lexique`, `action`.
   Toute autre balise fait échouer la fabrication.
8. Pas de superlatif non étayé, pas de promesse de résultat, aucune formule creuse.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<le chapitre complet en Markdown pivot>","wordCount":<entier>,"figKeys":["…"],"glossaryTerms":["…"],"factsUsed":["<identifiant de fait>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Un seul `{{aretenir}}`, de 3 à 5 puces.
- Au moins un `{{action}}`, concret et réalisable aujourd'hui.
- Chaque chiffre du texte figure dans FAITS, et son identifiant est dans `factsUsed`.
- `figKeys` et `glossaryTerms` listent EXACTEMENT les clés et termes réellement marqués.
- `wordCount` est le compte réel, à 10 % près de {{targetWords}}.
- Aucune balise hors de la liste autorisée.
