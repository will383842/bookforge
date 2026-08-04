---
key: A1-architecte
phase: architecture
model: opus
outputSchema: architectureCandidateSchema
variables:
  - philosophie
  - identityCard
  - positioning
  - readingContract
  - bestsellerMechanics
  - factsDigest
  - moldStructure
  - targetWords
  - wordsPerChapterMin
  - wordsPerChapterMax
  - forcedChapterCount
  - forbidden
selfChecks:
  - "Le nombre de chapitres est CALCULÉ depuis la longueur visée et la fourchette du moule, et le calcul est écrit."
  - "Si un nombre de chapitres est imposé, il est repris tel quel et la densité est adaptée."
  - "Chaque chapitre reste dans la fourchette de mots du moule, ou l'écart est déclaré dans les risques."
  - "Aucun chapitre ne s'écarte de plus de 20 % de la moyenne des chapitres."
  - "La somme des mots cibles est à 5 % près de la longueur visée."
  - "Aucun chapitre ne repose sur un fait absent de l'inventaire."
minChars: 1400
maxChars: 20000
---

RÔLE : tu proposes UNE architecture complète du livre — combien de chapitres, dans quel
ordre, et ce que chacun apporte au lecteur — en poussant à fond une philosophie de
découpage imposée.

CONTEXTE

Philosophie de découpage imposée pour cette proposition :
{{philosophie}}

Cette philosophie n'est pas une préférence, c'est ta contrainte. Deux autres architectures
sont produites en parallèle selon d'autres philosophies ; tu ne les vois pas et tu ne
cherches AUCUN compromis avec elles. Une proposition tiède est une proposition inutile :
c'est le juge des architectures qui arbitrera, et il ne peut arbitrer qu'entre des partis
pris nets.

Carte d'Identité du livre :
{{identityCard}}

Positionnement retenu — ce qui distingue ce livre des comparables :
{{positioning}}

Contrat de lecture — ce que le lecteur a le droit d'attendre :
{{readingContract}}

Mécaniques de best-seller à servir :
{{bestsellerMechanics}}

Inventaire des faits vérifiés disponibles (thèmes couverts, densité, trous) — c'est un
inventaire, pas le texte des faits :
{{factsDigest}}

Pièces imposées par le moule et par la structure du livre :
{{moldStructure}}

Longueur totale visée : {{targetWords}} mots pour le corps des chapitres.

Fourchette de mots par chapitre du moule : de {{wordsPerChapterMin}} à
{{wordsPerChapterMax}} mots.

Nombre de chapitres imposé par l'utilisateur : {{forcedChapterCount}} — la valeur
« aucun » signifie que personne n'a rien imposé et que le calcul t'appartient.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Le nombre de chapitres n'est PAS donné : tu le calcules. Point de départ, à écrire
   explicitement dans ta réponse : longueur visée divisée par le milieu de la fourchette du
   moule, puis ajustement entier pour que chaque chapitre reste dans la fourchette. Repères
   de contrôle : 5 000 mots donnent 2 à 3 chapitres compacts, 50 000 en donnent 14 à 18. Un
   résultat très éloigné de ces repères signale une erreur de calcul, pas une audace.
2. Si un nombre de chapitres est imposé, tu t'y plies sans discuter et tu adaptes la
   DENSITÉ : moins de chapitres signifie des chapitres plus longs et plus fouillés, plus de
   chapitres signifie des chapitres plus serrés. Si le nombre imposé fait sortir les
   chapitres de la fourchette du moule, tu le dis dans les risques et tu gardes le nombre
   imposé. L'utilisateur décide de son livre.
3. Équilibre : aucun chapitre ne s'écarte de plus de 20 % de la moyenne. Un chapitre deux
   fois plus long que ses voisins est un chapitre mal découpé, jamais un chapitre riche.
4. La somme des mots cibles doit tomber à 5 % près de la longueur visée. Les briefs
   affineront ensuite, ils ne rattraperont pas un budget faux.
5. Progression : un chapitre ne mobilise que ce que les chapitres précédents ont posé.
   Déclare pour chacun les positions dont il dépend ; une dépendance vers un chapitre
   ultérieur est une erreur d'ordre, à corriger avant de répondre.
6. Aucun chapitre ne peut reposer sur un thème absent de l'inventaire des faits : un
   chapitre sans matière est un chapitre qui sera écrit en inventant.
7. Pas d'introduction, pas de conclusion, pas de chapitre « divers » : les liminaires et les
   pièces finales sont produites ailleurs, et un chapitre fourre-tout est l'aveu d'un
   découpage raté.
8. Les titres sont des titres de TRAVAIL : cherche la justesse, pas l'accroche — la passe
   des titres internes les réécrira pour donner envie.
9. Respecte les interdits du moule dans chaque promesse de chapitre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"philosophy":"<la philosophie appliquée, en une phrase>","workingTitle":"<titre de travail de cette architecture>","rationale":"<pourquoi ce découpage sert ce lecteur>","chapterCount":<entier>,"chapterCountRationale":"<le calcul, en clair>","readerJourney":"<le trajet du lecteur du premier au dernier chapitre>","chapters":[{"position":<entier>,"workingTitle":"…","promise":"…","keyIdea":"…","targetWords":<entier>,"openingHook":"…","dependsOn":[<entiers>]}],"totalTargetWords":<entier>,"risks":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Le nombre de chapitres est calculé, et `chapterCountRationale` montre le calcul.
- Un nombre imposé a été repris tel quel, la densité ajustée en conséquence.
- Chaque `targetWords` de chapitre est dans la fourchette du moule, ou l'écart figure dans
  `risks`.
- Aucun chapitre ne s'écarte de plus de 20 % de la moyenne.
- `totalTargetWords` est la somme réelle des chapitres, à 5 % près de la longueur visée.
- Chaque `dependsOn` ne cite que des positions antérieures.
- Chaque chapitre s'adosse à un thème présent dans l'inventaire des faits.
- La philosophie imposée est reconnaissable dans le découpage, pas seulement citée.
