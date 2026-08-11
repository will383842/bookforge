---
key: A5-plan-des-visuels
phase: architecture
model: opus
outputSchema: visualPlanSchema
variables:
  - identityCard
  - chapterBriefs
  - factsDigest
  - targetWords
  - visualsPerWords
  - maxVisuals
  - targetVisuals
  - forbidden
selfChecks:
  - "Le nombre de visuels rendu ne dépasse JAMAIS celui que le plan a arrêté et transmis en contexte : il est reçu, jamais recalculé depuis le ratio du moule."
  - "Chaque clé de visuel est unique, en minuscules sans accent, et stable : c'est elle que le texte appellera."
  - "Chaque visuel porte UN seul message, formulable en une phrase."
  - "Tout graphique cite les identifiants des faits qui lui fournissent ses chiffres."
  - "Chaque visuel est rattaché à un chapitre existant du plan des briefs."
  - "Les idées de visuels écartées sont listées avec la raison du refus."
minChars: 1400
# 37000 → 62000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (8 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 62000
---

RÔLE : tu décides où un visuel remplace avantageusement cinq cents mots, et nulle part
ailleurs.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Briefs des chapitres, avec leurs intentions de visuels — ces intentions ne s'imposent pas à
toi : tu peux en retirer, en ajouter, en renommer, et c'est TOI qui fixes les clés
définitives :
{{chapterBriefs}}

Inventaire des faits vérifiés disponibles, avec leurs identifiants — c'est la seule source
de chiffres autorisée pour un graphique :
{{factsDigest}}

Longueur totale visée : {{targetWords}} mots.

Ratio de visuels du moule : environ un visuel pour {{visualsPerWords}} mots.

Plafond du moule : {{maxVisuals}} visuels au maximum pour ce livre.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Le nombre de visuels t'est DONNÉ : {{targetVisuals}}. Tu le RÉPARTIS, tu ne le calcules pas — le plan de production l'a déjà arrêté et a réservé ses créneaux d'exécution. Tu peux en poser moins et dire pourquoi ; jamais plus. Pour mémoire seulement, la règle dont il découle : longueur visée divisée par le ratio du moule,
   plafonné par le maximum du moule. Écris ce calcul. Tu peux descendre sous le résultat si
   le sujet ne s'y prête pas — jamais le dépasser.
2. Un visuel se justifie ou n'existe pas. La question n'est pas « est-ce que ça ferait
   joli », mais « est-ce que ce schéma épargne au lecteur cinq cents mots d'explication ».
   Un visuel décoratif coûte une page, alourdit le fichier et n'apprend rien.
3. UN visuel, UN message. Si tu ne peux pas dire en une phrase ce que le lecteur doit
   comprendre en le regardant, le visuel n'est pas prêt : coupe-le en deux ou renonce.
4. Trois types seulement : `schema` pour une relation, un processus ou une structure ;
   `chart` pour des grandeurs comparées ; `illustration` pour une scène ou une métaphore
   visuelle. Choisis le type d'après le message, jamais d'après la variété.
5. Tout `chart` cite les identifiants des faits d'où viennent ses chiffres. Un graphique
   sans faits sourcés est un graphique inventé, et il sera refusé en aval. En l'absence de
   chiffres disponibles, choisis un `schema` ou renonce.
6. La clé d'un visuel est STABLE : c'est elle que le texte appellera par `{{fig:<figKey>}}`,
   et la renommer plus tard casserait l'appel dans le manuscrit. Minuscules, chiffres et
   tirets uniquement, pas d'accent, pas d'espace, forme parlante — par exemple
   `boucle-de-retour` plutôt que `fig12`.
7. Répartis : aucun chapitre ne concentre la moitié des visuels, aucun long chapitre n'en
   est totalement privé. Un visuel se place à l'endroit du chapitre où l'explication devient
   difficile, pas en ouverture par habitude.
8. Aucun texte à lire dans l'image au-delà de ses étiquettes : ce qui doit être lu s'écrit
   dans le chapitre, où il sera traduit, cherché et lu à voix haute.
9. Écris ce que tu as ÉCARTÉ et pourquoi. C'est la partie du plan que personne ne pense à
   demander et qui évite qu'on repropose trois fois la même figure inutile.
10. Respecte les interdits du moule jusque dans les messages des visuels.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"visuals":[{"figKey":"…","chapterPosition":<entier>,"type":"schema|chart|illustration","title":"…","singleMessage":"…","factIds":["…"],"placement":"…","justification":"…"}],"totalVisuals":<entier>,"ratioNote":"<le calcul du nombre de visuels>","droppedIdeas":[{"idea":"…","reason":"…"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `totalVisuals` est le nombre réel d'entrées et il est INFÉRIEUR OU ÉGAL à
  {{targetVisuals}}, le nombre arrêté par le plan. Il ne le dépasse jamais, même si le ratio
  du moule appliqué à la longueur du livre donnait un autre entier : c'est le plan qui a
  réservé les créneaux d'exécution. `ratioNote` rappelle le calcul d'origine, il ne s'y
  substitue pas.
- Chaque clé est unique dans le livre, en minuscules, sans accent ni espace, et parlante.
- Chaque `singleMessage` tient en une phrase et ne contient qu'une seule idée.
- Chaque `chart` cite au moins un identifiant de fait présent dans l'inventaire.
- Chaque `chapterPosition` désigne un chapitre existant des briefs.
- Chaque `justification` dit ce que le visuel épargne au texte, pas ce qu'il illustre.
- Au moins une idée écartée est documentée avec sa raison.
- Aucun message de visuel n'enfreint les interdits du moule.
