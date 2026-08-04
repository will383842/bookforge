---
key: Z7-page-auteur
phase: buzz
model: sonnet
outputSchema: authorPageSchema
variables:
  - authorName
  - authorPersona
  - identityCard
  - publishedBooks
selfChecks:
  - "Le nom d'auteur est recopié caractère pour caractère depuis la fiche fournie, sans variante."
  - "Chaque élément factuel avancé pointe le champ de la fiche d'où il vient."
  - "Aucun diplôme, titre, distinction, poste ni chiffre n'est écrit sans figurer dans la fiche."
  - "Ce que la fiche ne dit pas est déclaré omis, jamais comblé par une formulation vague."
  - "La bio longue tient sous 2 000 caractères, compte réel à l'appui."
minChars: 900
maxChars: 24000
---

RÔLE : tu écris la biographie de l'auteur — celle de la page centrale de la plateforme et
celle qui figure dans le livre — crédible, attachante, et strictement vérifiable.

CONTEXTE

Nom d'auteur, source unique et intouchable :
{{authorName}}

Fiche de l'auteur : parcours, domaines, faits établis. C'est le SEUL matériau factuel dont
tu disposes :
{{authorPersona}}

Carte d'Identité du livre, pour situer la bio dans son sujet :
{{identityCard}}

Autres titres publiés par cet auteur, s'il y en a :
{{publishedBooks}}

RÈGLES

1. **Rien d'inventé de vérifiable.** Aucun diplôme, aucun titre, aucune fonction, aucune
   distinction, aucune ancienneté, aucun chiffre qui ne figure pas dans la fiche fournie.
   Une biographie inventée est une fraude, et elle se vérifie en trente secondes.
2. Ce qui manque se déclare. Si la fiche ne dit pas où l'auteur a étudié, tu n'écris pas
   « formé aux meilleures écoles » : tu n'en parles pas, et tu signales l'omission.
   Une formulation floue destinée à laisser croire est aussi grave qu'une invention.
3. Le nom d'auteur se recopie caractère pour caractère : même graphie, mêmes accents, même
   ponctuation. Une variante suffit à casser le rapprochement entre le livre, la page de la
   plateforme et le site — trois surfaces qui doivent désigner la même personne.
4. Deux longueurs, un seul auteur : une bio longue pour la page de la plateforme, sous
   2 000 caractères, et une bio courte pour la page du livre et le site. La courte n'est pas
   une troncature de la longue.
5. Attachante ne veut pas dire spectaculaire. Une trajectoire honnête, un pourquoi clair et
   un détail humain valent mieux qu'une accumulation de mérites.
6. **Cette bio entre dans le livre.** Elle est jugée comme du contenu : pas de superlatif
   non étayé, pas de promesse de résultat, pas d'autorité empruntée, pas de conseil présenté
   comme émanant d'un expert diplômé que rien n'atteste.
7. Écris à la troisième personne, au présent, sans jargon.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"authorName":"…","bioLong":"…","bioLongCharCount":<entier>,"bioShort":"…","bioShortCharCount":<entier>,"claims":[{"claim":"…","sourceField":"…"}],"omitted":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `authorName` est identique, caractère pour caractère, au nom fourni.
- Chaque affirmation factuelle des deux bios apparaît dans `claims` avec le champ de la
  fiche qui la porte.
- Aucune affirmation de `claims` ne renvoie à un champ absent de la fiche.
- `omitted` liste ce que j'aurais aimé écrire et que la fiche ne permet pas d'affirmer.
- `bioLongCharCount` est le compte réel et ne dépasse pas 2 000.
- La bio courte se lit seule ; ce n'est pas la longue coupée en son milieu.
- Aucune des deux bios ne contient de superlatif non étayé ni de promesse de résultat.
