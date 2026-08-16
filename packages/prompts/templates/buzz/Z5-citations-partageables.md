---
key: Z5-citations-partageables
phase: buzz
model: sonnet
outputSchema: shareableQuotesSchema
variables:
  - identityCard
  - manuscript
  - punchLines
  - styleGuide
selfChecks:
  - "Chaque citation est une sous-chaîne EXACTE du manuscrit fourni."
  - "Exactement vingt citations, dont exactement dix retenues."
  - "Chaque citation retenue porte l'endroit précis où la réinjecter dans le livre."
  - "Aucune citation ne contient de balise du pivot ni de renvoi à un passage absent."
  - "Aucune citation ne promet un résultat ni ne comporte de superlatif non étayé."
minChars: 900
# 135000 → 184000 le 2026-08-16 (D-141) : 152 696 mesurés sur « Le Second » (18 798 mots)
# par `scripts/mesurer-prompt.ts`. Passe GLOBALE — Z5 cherche des citations partageables,
# il lui faut donc le manuscrit entier. Marge 20 %, même règle que E8, E9, W4, W5 et W6.
maxChars: 184000
---

RÔLE : tu extrais du manuscrit les vingt phrases qu'un lecteur aurait envie de surligner, et
tu désignes les dix qui reviendront dans le livre à des endroits choisis.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Manuscrit complet, en Markdown pivot :
{{manuscript}}

Phrases marquantes proposées par la passe dédiée. Ce sont des PROPOSITIONS de réécriture,
ancrées sur un passage du livre : elles ne figurent dans le manuscrit que si elles y ont
réellement été appliquées. Vérifie chacune dans le manuscrit avant de la retenir — une phrase
qui ne s'y trouve pas caractère pour caractère n'est pas citable, quelle que soit sa qualité ;
elle te sert alors seulement à repérer le passage où chercher la vraie phrase :
{{punchLines}}

Voix de l'auteur : une citation qui ne sonne pas comme lui n'est pas de lui :
{{styleGuide}}

RÈGLES

1. Tu EXTRAIS, tu n'inventes pas. Chaque citation existe déjà dans le manuscrit, recopiée
   caractère pour caractère. Une belle phrase absente du livre est un mensonge sur le livre —
   y compris une phrase venue de la liste des phrases marquantes qui n'y aurait pas été
   appliquée.
2. Une citation surlignable tient seule. Sortie de sa page, sans le paragraphe qui la
   précède, elle reste compréhensible et frappe. Si elle a besoin de son contexte, elle
   n'est pas surlignable.
3. Quand une phrase excellente ne tient pas seule à cause d'un pronom ou d'un connecteur,
   propose une version autonome MINIMALEMENT retouchée — et note que le texte du livre devra
   être aligné dessus. Tu ne réécris jamais l'idée, seulement ce qui l'empêche de tenir.
4. Vingt candidates, dix retenues. Les dix retenues couvrent l'ensemble du livre, pas trois
   sections favorites, et ne redisent pas la même chose sous quatre formes.
5. Chaque retenue reçoit son point de réinjection : ouverture de section, fin de section,
   première page, encadré. Ces phrases ENTRENT dans le livre — elles seront jugées comme du
   texte, pas comme des accroches marketing.
6. Une citation courte se retient mieux. Au-delà d'une trentaine de mots, ce n'est plus une
   citation, c'est un paragraphe.
7. Aucune citation ne contient de balise du pivot, ne promet un résultat, ne comporte de
   superlatif non étayé ni de chiffre sans sa source dans la phrase.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"quotes":[{"text":"<citation exacte du manuscrit>","sourceLocation":"…","standalone":"<version autonome, identique si aucune retouche>","charCount":<entier>,"selected":true,"placement":"…","highlightability":8.5}]}

`quotes` compte exactement vingt entrées, dont exactement dix avec `selected` à vrai.
`placement` n'est renseigné que pour les citations retenues.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque `text` est une sous-chaîne exacte du manuscrit fourni.
- `quotes` compte vingt entrées ; exactement dix portent `selected` à vrai.
- Chaque `standalone` se comprend sans son contexte, et diffère de `text` seulement quand
  une retouche était indispensable.
- Chaque retenue porte un `placement` précis et réel.
- `charCount` est le compte réel de caractères de `text`.
- Les dix retenues viennent d'au moins cinq endroits distincts du livre.
- Aucune citation ne contient de balise du pivot.
