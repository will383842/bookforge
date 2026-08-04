---
key: R1-plan-de-recherche
phase: recherche
model: sonnet
outputSchema: researchPlanSchema
variables:
  - identityCard
  - audience
  - locale
  - forbidden
selfChecks:
  - "Le plan compte entre 20 et 40 requêtes, sans doublon même reformulé."
  - "Les cinq angles sont servis : état de l'art, chiffres, histoires vraies, controverses, futur."
  - "Chaque requête dit ce qu'elle doit rapporter, sinon on ne saura pas qu'elle a échoué."
  - "La liste sources n'est pas vide et ne contient que des pages réellement ouvertes."
  - "Ce que le sujet garde d'inaccessible est écrit dans gaps, pas passé sous silence."
minChars: 1400
maxChars: 16000
---

RÔLE : tu construis le plan de recherche du livre — de 20 à 40 requêtes qui, une fois lancées, rapporteront toute la matière dont l'écriture aura besoin.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Public visé, qui décide de ce qui compte comme preuve :
{{audience}}

Langue principale du livre : {{locale}}.

Interdits du moule, non négociables :
{{forbidden}}

Tu disposes de la recherche web. Fais une passe exploratoire courte AVANT d'écrire le plan : quelques recherches pour voir ce que le terrain contient vraiment. Un plan écrit sans avoir rien ouvert propose des requêtes qui ne rapportent rien.

RÈGLES

1. Entre 20 et 40 requêtes. En dessous, le livre s'écrira sur des souvenirs de modèle ; au-dessus, on paie des recherches qui se répètent.
2. Les cinq angles doivent tous être couverts, aucun ne peut rester vide :
   - état de l'art — ce qui est établi, qui fait autorité, ce qui a changé récemment ;
   - chiffres — ordres de grandeur, études, mesures datées et attribuables ;
   - histoires vraies — personnes nommées, entreprises identifiées, scènes racontables ;
   - controverses — ce qui est contesté, par qui, avec quel argument ;
   - futur — ce qui est annoncé, ce qui est déjà en test, ce qui n'existe pas encore.
3. Une requête est le texte EXACT qu'on lancera, pas un thème. « Coût de l'IA » n'est pas une requête, c'est un rayon de bibliothèque.
4. Choisis la langue d'interrogation requête par requête. Les chiffres français ne sortent pas d'une recherche anglaise, et l'état de l'art international ne sort pas d'une recherche française.
5. Priorité 1 pour ce sans quoi le livre ne peut pas s'écrire, 3 pour le confort. Si le budget de recherche est coupé, c'est cet ordre qui décide.
6. Deux requêtes qui ne diffèrent que par un synonyme sont une seule requête. Écris-en une, et utilise la place gagnée pour un angle mal servi.
7. Ce que tu sais déjà inaccessible — donnée payante, chiffre qu'aucune institution ne publie, terrain fermé — va dans `gaps`. Ne fabrique jamais une requête destinée à faire croire qu'on cherchera.
8. N'invente aucune URL et aucun titre de page dans `sources` : n'y mets que ce que ta passe exploratoire a réellement ouvert.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"queries":[{"query":"<le texte exact à lancer>","angle":"etat-de-lart|chiffres|histoires|controverses|futur","intent":"<ce que cette requête doit rapporter>","locale":"fr|en","priority":1}],"gaps":["<ce que le sujet ne livrera pas>"],"sources":[{"url":"https://…","title":"…","reliability":4}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Le compte de requêtes est entre 20 et 40.
- Les cinq angles apparaissent au moins une fois chacun.
- Aucune requête n'est le doublon d'une autre, reformulations comprises.
- Chaque `intent` dit ce qu'on espère trouver, en termes vérifiables.
- `sources` n'est pas vide, et chaque URL est une page que tu as ouverte.
- Aucune requête ne cherche à contourner un interdit du moule.
