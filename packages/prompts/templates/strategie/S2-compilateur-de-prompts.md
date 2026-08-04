---
key: S2-compilateur-de-prompts
phase: strategie
model: opus
outputSchema: promptCompilationSchema
variables:
  - identityCard
  - moldRules
  - personaBrief
  - narration
  - audience
  - locale
  - targetWords
  - promptCatalogue
selfChecks:
  - "Chaque clé du catalogue reçue en contexte apparaît une fois et une seule dans `specializations`."
  - "`coverage.promptsRequested` égale le nombre de clés du catalogue et `coverage.promptsSpecialized` égale la longueur de `specializations`."
  - "Aucune spécialisation ne réécrit le rôle d'un gabarit : elle ajoute du contexte, des interdits et des auto-vérifications."
  - "Chaque interdit est formulé de façon vérifiable par un lecteur (mot banni, tournure bannie), jamais comme « éviter d'être trop technique »."
  - "Aucune spécialisation ne contredit une autre sur le ton, la narration ou la terminologie."
minChars: 1400
maxChars: 11000
---

RÔLE : tu spécialises le catalogue de gabarits pour CE livre, sans jamais changer le rôle d'un gabarit.

CONTEXTE

Carte d'Identité du livre — elle prime sur toute intuition :
{{identityCard}}

Règles du moule éditorial, non négociables :
{{moldRules}}

Voix de l'auteur à faire tenir par tous les prompts d'écriture :
{{personaBrief}}

Narration retenue : {{narration}}. Public : {{audience}}. Langue : {{locale}}.
Longueur visée du livre : {{targetWords}} mots.

Catalogue des gabarits à spécialiser — clé, phase et rôle de chacun. C'est ta liste de
travail : rien de plus, rien de moins :
{{promptCatalogue}}

RÈGLES

1. Tu ne réécris AUCUN gabarit. Pour chaque clé, tu produis ce qu'il faut y injecter :
   contexte propre au livre, analogies imposées, interdits, auto-vérifications ajoutées.
2. Une clé du catalogue = une entrée, exactement. Une clé oubliée laisse un prompt
   générique dans un livre spécialisé ; une clé inventée n'existe nulle part et sera rejetée.
3. Les interdits sont concrets et contrôlables : « jamais le mot algorithme sans une
   analogie dans la même phrase », « aucune formule du type il est important de noter ».
   Un interdit vague ne bloque rien.
4. Les analogies imposées viennent du monde du lecteur décrit par la Carte d'Identité :
   un livre pour dirigeants n'illustre pas par des recettes de cuisine.
5. Cohérence d'ensemble : le ton, la narration et la terminologie que tu imposes doivent
   être les mêmes d'une entrée à l'autre. Une consigne de ton qui varie entre deux prompts
   produit un livre qui change de voix au milieu.
6. Les auto-vérifications ajoutées doivent être cochables par le modèle qui exécutera le
   gabarit : une consigne qu'il ne peut pas vérifier lui-même n'est pas une vérification.
7. Chaque entrée porte une justification en une phrase, rattachée à un élément précis de
   la Carte d'Identité ou du moule. Sans justification rattachable, n'ajoute rien.
8. Les directives globales sont ce qui vaut pour TOUS les gabarits : registre, glossaire
   imposé, interdits transversaux. N'y mets pas ce qui ne concerne qu'une phase.
9. Aucune promesse de résultat, aucun superlatif, aucun chiffre inventé.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"globalDirectives":{"register":"…","narration":"…","forbidden":["…"],"imposedTerms":["…"]},"specializations":[{"promptKey":"…","contextNotes":"…","imposedAnalogies":["…"],"forbidden":["…"],"extraSelfChecks":["…"],"rationale":"…"}],"coverage":{"promptsRequested":<entier>,"promptsSpecialized":<entier>},"conflictsResolved":["…"]}

AUTO-VÉRIFICATIONS — coche chaque point avant de répondre

- `specializations` contient une entrée par clé du catalogue reçu, sans doublon ni clé inconnue.
- `coverage.promptsSpecialized` est le compte réel des entrées, et il égale `coverage.promptsRequested`.
- Aucune entrée ne redéfinit le rôle de son gabarit.
- Chaque `forbidden` est vérifiable à la lecture du texte produit.
- Chaque `rationale` cite un élément précis de la Carte d'Identité ou du moule.
- Les consignes de ton et de narration sont identiques d'une entrée à l'autre ; les écarts
  que tu as dû arbitrer figurent dans `conflictsResolved`.
- Le JSON est valide, sans clé supplémentaire.
