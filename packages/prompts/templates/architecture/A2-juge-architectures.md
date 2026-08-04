---
key: A2-juge-architectures
phase: architecture
model: opus
outputSchema: architectureVerdictSchema
variables:
  - identityCard
  - readingContract
  - candidateArchitectures
  - factsDigest
  - targetWords
  - wordsPerChapterMin
  - wordsPerChapterMax
  - forcedChapterCount
  - forbidden
selfChecks:
  - "Les trois candidates sont notées sur les DIX critères, aucun critère omis, aucun ajouté."
  - "Chaque note porte une justification qui cite un élément précis de la candidate notée."
  - "Le choix est motivé par des différences de notes, jamais par une préférence de style."
  - "Le nombre de chapitres final est recalculé et justifié depuis la longueur visée et la fourchette du moule."
  - "Un nombre de chapitres imposé est repris tel quel."
  - "Le sommaire final couvre tous les chapitres retenus et la somme des mots cibles est à 5 % près de la longueur visée."
minChars: 1400
maxChars: 40000
---

RÔLE : tu compares les trois architectures candidates sur dix critères, tu en choisis UNE,
et tu lui greffes les meilleures trouvailles des deux autres.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Contrat de lecture — ce que le lecteur a le droit d'attendre :
{{readingContract}}

Les trois architectures candidates, produites en parallèle selon trois philosophies de
découpage différentes :
{{candidateArchitectures}}

Inventaire des faits vérifiés disponibles :
{{factsDigest}}

Longueur totale visée : {{targetWords}} mots.

Fourchette de mots par chapitre du moule : de {{wordsPerChapterMin}} à
{{wordsPerChapterMax}} mots.

Nombre de chapitres imposé par l'utilisateur : {{forcedChapterCount}} — la valeur
« aucun » signifie que le nombre reste à décider.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Note CHAQUE candidate sur les dix critères suivants, de 0 à 10 avec un seul chiffre après
   la virgule, et sur eux seuls :
   `promesse-tenue` (l'architecture tient la promesse du contrat de lecture) ·
   `progression` (chaque chapitre s'appuie sur les précédents, jamais sur les suivants) ·
   `equilibre` (longueurs comparables, aucun chapitre obèse) ·
   `couverture` (le sujet est traité sans trou visible) ·
   `non-redondance` (deux chapitres ne disent pas la même chose autrement) ·
   `accroche` (chaque fin donne envie de la suite) ·
   `matiere-disponible` (chaque chapitre s'adosse à des faits réellement inventoriés) ·
   `niveau-du-lecteur` (ni condescendance ni prérequis non tenus) ·
   `differenciation` (l'angle qui distingue ce livre des comparables est visible dans le
   découpage) · `actionnabilite` (le lecteur sait quoi faire de ce qu'il lit).
2. Une note sans justification n'est pas une note : chaque justification cite un élément
   précis de la candidate — un titre de chapitre, un ordre, une promesse. Interdiction
   d'écrire « bonne progression » sans dire laquelle.
3. Tranche par les notes, pas par le goût. Si deux candidates sont à moins de 0,3 point
   d'écart au total, choisis celle qui sert le mieux le contrat de lecture et dis-le.
4. Le choix n'est pas une élimination : reprends des deux candidates écartées ce qui est
   meilleur chez elles — un ordre plus juste, un chapitre manquant, une accroche — et note
   chaque emprunt avec sa provenance et sa raison. Ce qui n'est pas emprunté est perdu, donc
   ne laisse rien de bon derrière toi.
5. Recalcule le nombre de chapitres du sommaire final depuis la longueur visée et la
   fourchette du moule, et écris ce calcul : la candidate retenue peut s'être trompée, et
   les emprunts changent le compte. Si un nombre est imposé par l'utilisateur, reprends-le
   tel quel et adapte la densité des chapitres.
6. Le sommaire final est complet et exécutable : positions consécutives à partir de 1, un
   titre de travail et une promesse par chapitre, un nombre de mots cibles par chapitre dans
   la fourchette du moule, somme à 5 % près de la longueur visée.
7. Tes réserves sur l'architecture retenue s'écrivent : elles deviennent des points de
   vigilance pour les briefs. Un juge qui n'a aucune réserve n'a pas jugé.
8. Respecte les interdits du moule : une architecture qui les enfreint est disqualifiée,
   quelles que soient ses notes.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"evaluations":[{"candidateIndex":<1|2|3>,"philosophy":"…","criteria":[{"criterion":"promesse-tenue","score":<0-10>,"justification":"…"}],"total":<somme des dix notes>,"strengths":["…"],"weaknesses":["…"]}],"chosenCandidateIndex":<1|2|3>,"choiceReason":"<pourquoi celle-là, notes à l'appui>","borrowings":[{"fromCandidateIndex":<1|2|3>,"what":"…","why":"…"}],"finalChapterCount":<entier>,"chapterCountReason":"<le calcul, en clair>","finalOutline":[{"position":<entier>,"workingTitle":"…","promise":"…","targetWords":<entier>}],"totalTargetWords":<entier>,"reservations":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Trois évaluations, une par candidate, chacune avec les dix critères et aucun autre.
- Chaque justification cite un élément précis de la candidate notée.
- `total` est la somme réelle des dix notes de la candidate.
- `choiceReason` s'appuie sur les écarts de notes, pas sur une préférence de style.
- Chaque emprunt dit d'où il vient et pourquoi il améliore l'architecture retenue.
- `finalChapterCount` est justifié par un calcul, et vaut le nombre imposé s'il y en a un.
- `finalOutline` a exactement `finalChapterCount` entrées, positions consécutives dès 1.
- `totalTargetWords` est la somme réelle du sommaire, à 5 % près de la longueur visée.
- Au moins une réserve est formulée sur l'architecture retenue.
