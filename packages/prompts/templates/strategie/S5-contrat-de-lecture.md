---
key: S5-contrat-de-lecture
phase: strategie
model: opus
outputSchema: readingContractSchema
variables:
  - identityCard
  - marketStudy
  - positioning
  - bestsellerMechanics
  - audience
  - targetWords
  - targetChapters
selfChecks:
  - "Le nombre d'entrées de `chapters` est exactement celui demandé en contexte."
  - "Chaque entrée porte une croyance d'avant et une croyance d'après réellement différentes ; une reformulation de la même phrase est un contrat vide."
  - "Chaque `canDoAfter` commence par un verbe d'action et décrit un geste qu'un juge peut constater dans le texte."
  - "Aucune capacité promise ne dépend d'un outil, d'un achat ou d'un accompagnement extérieur au livre."
  - "`outOfScope` nomme au moins deux attentes que ce livre ne satisfera PAS."
minChars: 1400
maxChars: 60000
---

RÔLE : tu rédiges le contrat de lecture — ce que le lecteur saura faire et croira différemment à la fin, unité par unité — et il servira de référence à tous les juges.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Ce qui a été observé sur le marché — griefs des lecteurs, écarts à combler :
{{marketStudy}}

Positionnement retenu — promesse, ennemi commun, idée contre-intuitive :
{{positioning}}

Mécaniques imposées au livre — concept-signature, mantra, transformation visée :
{{bestsellerMechanics}}

Public : {{audience}}. Longueur visée : {{targetWords}} mots.
Nombre d'unités attendues au sommaire : {{targetChapters}}.

Le sommaire n'existe pas encore : c'est TON contrat qui le contraindra. Tu décris donc ce
que chaque unité doit accomplir, pas comment elle sera écrite.

RÈGLES

1. Une entrée par unité annoncée, ni plus ni moins. Numérote-les dans l'ordre de lecture.
2. Chaque unité fait basculer UNE croyance. Écris ce que le lecteur pense en y entrant et
   ce qu'il pense en la quittant. Si les deux phrases disent la même chose, l'unité ne
   sert à rien : refonds-la.
3. Chaque unité rend le lecteur capable de quelque chose de constatable. Formule au verbe
   d'action, à la première personne du lecteur : « je sais distinguer… », « je peux
   rédiger… ». « Comprendre » seul ne se constate pas ; dis à quoi cela se voit.
4. Une capacité promise doit être réalisable avec le livre seul. Rien qui suppose un
   logiciel payant, une formation ou un accompagnement.
5. Dis aussi ce que le livre NE promet pas. Un contrat qui ne délimite rien est un contrat
   qu'on ne peut pas tenir, et les avis négatifs viennent presque toujours de là.
6. La progression doit se tenir : ce qu'une unité exige comme acquis doit avoir été donné
   avant. Vérifie l'enchaînement de la première à la dernière.
7. Chaque promesse doit pouvoir être vérifiée par un juge à la lecture du texte final.
   Indique à quoi il verra qu'elle est tenue.
8. Aucun superlatif, aucune promesse de résultat extérieur au livre (gains, carrière,
   revenus), aucun chiffre que tu ne tiens pas d'un élément du contexte.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"bookPromise":"…","globalTransformation":{"from":"…","to":"…"},"finalCapabilities":["…"],"chapters":[{"chapterIndex":<entier>,"workingTitle":"…","beliefBefore":"…","beliefAfter":"…","canDoAfter":["…"],"requiresAcquired":["…"],"verifiableBy":"…"}],"outOfScope":["…"]}

AUTO-VÉRIFICATIONS — coche chaque point avant de répondre

- `chapters` compte exactement le nombre d'unités demandé, numérotées de 1 à ce nombre.
- Pour chaque entrée, `beliefBefore` et `beliefAfter` disent deux choses différentes.
- Chaque `canDoAfter` commence par un verbe d'action et se constate dans le texte.
- Chaque `requiresAcquired` renvoie à une unité PRÉCÉDENTE, jamais à une suivante.
- `verifiableBy` décrit ce qu'un juge doit trouver dans le texte pour valider l'unité.
- `finalCapabilities` est la synthèse des `canDoAfter`, sans capacité surgie de nulle part.
- `outOfScope` compte au moins deux attentes explicitement écartées.
- Le JSON est valide, sans clé supplémentaire.
