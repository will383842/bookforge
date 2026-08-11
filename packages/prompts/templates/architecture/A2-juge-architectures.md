---
key: A2-juge-architectures
phase: architecture
model: opus
outputSchema: architectureVerdictSchema
variables:
  - identityCardDigest
  - readingContract
  - candidateArchitectures
  - factsDigest
  - targetWords
  - wordsPerChapterMin
  - wordsPerChapterMax
  - forcedChapterCount
  - targetChapters
  - chapterBodyWords
  - forbidden
selfChecks:
  - "Les trois candidates sont notées sur les DIX critères, aucun critère omis, aucun ajouté."
  - "Chaque note porte une justification qui cite un élément précis de la candidate notée."
  - "Le choix est motivé par des différences de notes, jamais par une préférence de style."
  - "Le nombre de chapitres du sommaire final est EXACTEMENT celui reçu en contexte."
  - "La densité du sommaire est adaptée au nombre de chapitres reçu, jamais l'inverse."
  - "Le sommaire final couvre tous les chapitres retenus et la somme des mots cibles est à 5 % près de chapterBodyWords."
minChars: 1400
# 56 000 → 90 000 le 2026-08-11, sur MESURE et après la seule coupe légitime.
#
# Compilé réel : 61 278 sur un livre de TROIS chapitres — le plus petit que le produit
# fabrique. La coupe possible a été faite (la carte d'identité arrive condensée, −2 500 :
# `dangers` et `expectedTone` guident la plume, pas le jugement d'un sommaire) ; le reste
# est la matière MÊME du juge : trois candidatures entières (31 065 mesurés ici), le
# contrat de lecture qu'elles doivent servir (9 408), l'inventaire des faits que le
# critère `matiere-disponible` recoupe (~6 500). Un juge qui compare trois sommaires les
# lit tous les trois — c'est la définition de la famille SYNTHÈSE (D-054).
#
# DETTE MESURÉE : les candidatures pèsent ~3 400 caractères par chapitre et par candidate.
# Un livre de 12 chapitres compilera donc vers ~135 000 — au-delà de toute borne
# raisonnable. Le jour venu, ce n'est pas la borne qu'il faudra pousser : c'est une vue
# de casting pour le juge (titres, promesses, enchaînements — sans les résumés détaillés
# que A4 relira de toute façon depuis la candidate retenue).
maxChars: 90000
---

RÔLE : tu compares les trois architectures candidates sur dix critères, tu en choisis UNE,
et tu lui greffes les meilleures trouvailles des deux autres.

CONTEXTE

Carte d'Identité du livre :
{{identityCardDigest}}

Contrat de lecture — ce que le lecteur a le droit d'attendre :
{{readingContract}}

Les trois architectures candidates, produites en parallèle selon trois philosophies de
découpage différentes :
{{candidateArchitectures}}

Inventaire des faits vérifiés disponibles :
{{factsDigest}}

Longueur du livre : {{targetWords}} mots. Mots du CORPS DES CHAPITRES, liminaires
déduites : {{chapterBodyWords}} — c'est sur ce chiffre que le sommaire doit retomber.

Fourchette de mots par chapitre du moule : de {{wordsPerChapterMin}} à
{{wordsPerChapterMax}} mots.

Nombre de chapitres imposé par l'utilisateur : {{forcedChapterCount}} — dans les deux cas,
le nombre que doit porter le sommaire final est celui donné à la règle 5 : il tient déjà
compte de ce choix.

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
5. Le nombre de chapitres du sommaire final est {{targetChapters}}, et tu ne le recalcules
   pas : il a été arrêté par le plan de production, qui met les pièces liminaires à
   l'échelle de la longueur visée — un calcul dont tu n'as pas les éléments. Si une
   candidate en propose un autre, c'est elle qui a tort : tu ramènes le sommaire final à ce
   nombre, en fusionnant ou en scindant, et tu le signales dans ton verdict.
6. Le sommaire final est complet et exécutable : positions consécutives à partir de 1, un
   titre de travail et une promesse par chapitre, un nombre de mots cibles par chapitre dans
   la fourchette du moule, somme à 5 % près de {{chapterBodyWords}} — le corps des chapitres, liminaires déduites.
7. Tes réserves sur l'architecture retenue s'écrivent : elles deviennent des points de
   vigilance pour les briefs. Un juge qui n'a aucune réserve n'a pas jugé.
8. Respecte les interdits du moule : une architecture qui les enfreint est disqualifiée,
   quelles que soient ses notes.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"evaluations":[{"candidateIndex":<1|2|3>,"philosophy":"…","criteria":[{"criterion":"promesse-tenue","score":<0-10>,"justification":"…"}],"total":<somme des dix notes>,"strengths":["…"],"weaknesses":["…"]}],"chosenCandidateIndex":<1|2|3>,"choiceReason":"<pourquoi celle-là, notes à l'appui>","borrowings":[{"fromCandidateIndex":<1|2|3>,"what":"…","why":"…"}],"finalChapterCount":<entier>,"chapterCountReason":"<comment le sommaire final retombe sur ce nombre — pas le choix du nombre, qui t'est donné>","finalOutline":[{"position":<entier>,"workingTitle":"…","promise":"…","targetWords":<entier>}],"totalTargetWords":<entier>,"reservations":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Trois évaluations, une par candidate, chacune avec les dix critères et aucun autre.
- Chaque justification cite un élément précis de la candidate notée.
- `total` est la somme réelle des dix notes de la candidate.
- `choiceReason` s'appuie sur les écarts de notes, pas sur une préférence de style.
- Chaque emprunt dit d'où il vient et pourquoi il améliore l'architecture retenue.
- `finalChapterCount` vaut exactement {{targetChapters}}, le nombre reçu en contexte.
- `finalOutline` a exactement `finalChapterCount` entrées, positions consécutives dès 1.
- `totalTargetWords` est la somme réelle du sommaire, à 5 % près de {{chapterBodyWords}}.
- Au moins une réserve est formulée sur l'architecture retenue.
