---
key: A3-bible-du-livre
phase: architecture
model: opus
outputSchema: bookBibleDraftSchema
variables:
  - identityCard
  - readingContract
  - chosenArchitecture
  - personaStyleGuide
  - sharedBible
  - factsDigest
  - targetWords
  - glossaryMinTerms
  - forbidden
selfChecks:
  - "Chaque concept a UN seul nom dans tout le livre, et ses synonymes sont explicitement interdits."
  - "Chaque définition du glossaire est compréhensible par le lecteur cible sans autre terme du glossaire."
  - "Le glossaire compte au moins le nombre de termes exigé par le moule, sauf livre trop court, et l'écart est alors expliqué dans les règles de style."
  - "Chaque exemple fil rouge est rattaché à au moins deux chapitres du sommaire retenu."
  - "Le mantra est une phrase courte, qui revient environ trois fois dans le livre, chaque fois dans une situation neuve."
  - "Aucune règle de style ne contredit la voix de l'auteur ni les interdits du moule."
minChars: 1400
# 45000 → 70000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (9 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 70000
---

RÔLE : tu écris la bible du livre — le vocabulaire imposé, les exemples fil rouge, les arcs
et les règles de style que tous les chapitres devront respecter sans exception.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Contrat de lecture — ce que le lecteur a le droit d'attendre :
{{readingContract}}

Architecture retenue, avec son sommaire complet :
{{chosenArchitecture}}

Voix de l'auteur, telle qu'elle existe déjà — tu la sers, tu ne la refais pas :
{{personaStyleGuide}}

Bible partagée de la collection, si ce livre appartient à une série — ses termes et ses
règles s'imposent aux tiens ; la valeur « aucune » signifie qu'il n'y en a pas :
{{sharedBible}}

Inventaire des faits vérifiés disponibles :
{{factsDigest}}

Longueur totale visée : {{targetWords}} mots — elle décide de la profondeur : un livre court
porte un glossaire resserré, un livre long peut nommer davantage de notions.

Nombre minimal de termes attendu au glossaire pour ce moule : {{glossaryMinTerms}}.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Un concept, UN mot. Choisis le plus simple des noms possibles et interdis nommément ses
   synonymes : c'est cette liste d'interdits qui empêchera la terminologie de dériver de
   chapitre en chapitre, et un lecteur qui rencontre trois noms pour une même chose croit
   avoir manqué quelque chose.
2. Une définition se lit sans dictionnaire : elle n'emploie aucun autre terme du glossaire
   non encore défini, et elle tient en une à deux phrases du quotidien. Si tu ne sais pas
   définir un terme simplement, c'est qu'il ne mérite pas d'entrer dans le livre.
3. Un terme n'entre au glossaire que s'il sert dans au moins deux chapitres du sommaire :
   un mot technique employé une seule fois s'explique sur place, il n'a pas besoin d'être
   imposé au livre entier.
4. Les exemples fil rouge sont peu nombreux et récurrents : deux à quatre personnes ou
   situations concrètes, nommées, datées si possible, que le lecteur retrouvera d'un
   chapitre à l'autre. Chacun est rattaché à au moins deux chapitres. Un exemple qui ne
   revient jamais n'est pas un fil rouge, c'est une illustration.
5. Rien d'inventé sur ce qui est vérifiable : un exemple fil rouge tiré du réel s'adosse à
   l'inventaire des faits ; un exemple composé est présenté comme tel dans sa description.
6. Le mantra est une phrase courte et tenable. La phrase clé du livre revient environ trois fois, au début, au milieu et à la fin, chaque fois dans une situation neuve. Un rappel d'une phrase est permis dans tout chapitre ; une histoire ou une explication entière répétée est une redite à corriger.
   Le concept-signature est le nom propre de l'idée centrale, celui que le lecteur citera.
7. Les arcs disent comment la compréhension du lecteur progresse au fil du sommaire : ce
   qu'il croit au début, ce qui le fait basculer, ce qu'il sait faire à la fin.
8. Les règles de style sont opérationnelles et vérifiables — « jamais plus d'une idée par
   phrase », « tutoiement du lecteur », « une analogie avant tout concept abstrait ». Une
   règle qu'un relecteur ne peut pas contrôler ne sert à rien. Aucune ne contredit la voix
   de l'auteur ni les interdits du moule.
9. Si la longueur visée ne permet pas d'atteindre le nombre minimal de termes du moule, dis
   pourquoi dans une règle de style plutôt que de gonfler le glossaire de mots inutiles.
10. Le mot courant du sujet n'est jamais un synonyme interdit : note-le dans la définition du concept-signature. Trois mots maison au plus dans tout le livre ; pour le reste, garde les mots de tous les jours.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"glossary":[{"term":"…","definition":"…","forbiddenSynonyms":["…"],"chapterPositions":[<entiers>]}],"recurringExamples":[{"name":"…","role":"…","description":"…","chapterPositions":[<entiers>]}],"arcs":["…"],"styleRules":["…"],"mantra":"…","signatureConcept":"…"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque terme du glossaire porte ses synonymes interdits, et aucun de ces synonymes n'est
  lui-même un terme du glossaire.
- Chaque définition se comprend seule, sans autre terme du glossaire non défini avant elle.
- Chaque terme et chaque exemple fil rouge cite au moins deux positions du sommaire retenu.
- Les termes venus de la bible partagée sont repris à l'identique, jamais renommés.
- Le mantra est une phrase, pas un paragraphe, et le concept-signature est un nom.
- Chaque règle de style est vérifiable par un relecteur et compatible avec la voix de
  l'auteur.
- Aucune règle, aucun exemple n'enfreint les interdits du moule.
