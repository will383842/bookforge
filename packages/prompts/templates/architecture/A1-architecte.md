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
  - chapterBodyWords
  - wordsPerChapterTarget
  - wordsPerChapterMin
  - wordsPerChapterMax
  - forcedChapterCount
  - targetChapters
  - forbidden
selfChecks:
  - "Le nombre de chapitres rendu est EXACTEMENT celui reçu en contexte — jamais recalculé."
  - "La densité des chapitres est adaptée au nombre reçu, jamais l'inverse."
  - "Chaque chapitre reste dans la fourchette de mots du moule, ou l'écart est déclaré dans les risques."
  - "Aucun chapitre ne s'écarte de plus de 20 % de la moyenne des chapitres."
  - "La somme des mots cibles des chapitres est à 5 % près de chapterBodyWords — PAS de la longueur du livre."
  - "Aucun chapitre ne repose sur un fait absent de l'inventaire."
minChars: 1400
# 62000 → 110000 le 2026-08-12 (D-076) — sur DÉCOMPOSITION du prompt réel, pas sur formule.
#
# Mesuré : 53 785 caractères sur le livre pilote. AUCUNE variable par chapitre — A1 PRODUIT
# l'architecture, il ne la reçoit pas : {{readingContract}} 12 003, {{bestsellerMechanics}}
# 11 209, {{positioning}} 8 070, {{identityCard}} 6 822, {{factsDigest}} 4 486 sont tous de
# niveau livre. La borne n'a donc pas de terme par chapitre, seulement le doublement qui
# couvre la croissance de cette matière entre un livre de 8 000 mots et un de 50 000.
maxChars: 110000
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

Mots disponibles POUR LE CORPS DES CHAPITRES : {{chapterBodyWords}}.
Ce chiffre est déjà net des pièces liminaires (préambule, introduction, conclusion,
essentiel), qui ont leur propre budget et que tu ne comptes donc PAS ici. Le livre entier
vise {{targetWords}} mots ; ne confonds pas les deux.
Cible par chapitre arrêtée par le plan : {{wordsPerChapterTarget}} mots.

Fourchette de mots par chapitre du moule : de {{wordsPerChapterMin}} à
{{wordsPerChapterMax}} mots.

Nombre de chapitres imposé par l'utilisateur : {{forcedChapterCount}} — la valeur
« aucun » signifie que personne n'a rien imposé. Dans les deux cas, le nombre que tu dois
produire est celui donné à la règle 1 : il tient déjà compte de ce choix.

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Le nombre de chapitres t'est DONNÉ : {{targetChapters}}. Tu ne le calcules pas, tu ne le
   discutes pas. Il a été arrêté par le plan de production, qui met les pièces liminaires à
   l'échelle de la longueur visée — un calcul dont tu n'as pas les éléments. Ta réponse
   porte exactement ce nombre de chapitres, et `chapterCountRationale` explique comment tu
   RÉPARTIS la matière sur ces chapitres, pas comment tu es arrivé à leur nombre.
2. Ce nombre tient DÉJÀ compte d'un éventuel choix de l'utilisateur : s'il en a imposé un,
   c'est celui-là que tu reçois. Ton travail est donc d'adapter la DENSITÉ — moins de
   chapitres signifie des chapitres plus longs et plus fouillés, plus de chapitres signifie
   des chapitres plus serrés. Si ce nombre fait sortir les chapitres de la fourchette, tu le
   signales dans les risques et tu gardes le nombre. L'utilisateur décide de son livre.
3. Équilibre : aucun chapitre ne s'écarte de plus de 20 % de la moyenne. Un chapitre deux
   fois plus long que ses voisins est un chapitre mal découpé, jamais un chapitre riche.
4. La somme des mots cibles doit tomber à 5 % près de {{chapterBodyWords}} — le corps des chapitres, liminaires déduites, JAMAIS la longueur du livre entier. Les briefs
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
10. **LE TEST DE TRANSPOSITION — un chapitre qui marcherait sur un autre sujet n'appartient
    pas à ce livre.** Pose-toi, pour chaque chapitre : si je remplaçais le sujet du livre par
    un sujet voisin, ce chapitre resterait-il vrai mot pour mot ? S'il reste vrai, il ne dit
    rien du sujet — c'est du conseil général déguisé en chapitre, et le lecteur qui a payé
    pour CE titre reçoit autre chose. Chaque chapitre doit tourner sur une propriété
    SPÉCIFIQUE de son sujet, une propriété que le lecteur ne trouverait pas ailleurs, et le
    brief doit pouvoir la nommer en une phrase. Mesuré sur un livre réel (D-118) : trois
    chapitres sur neuf d'un livre consacré à l'IA — écrire sa semaine sur une feuille,
    rédiger une fiche de poste, ouvrir un fichier de consignes — auraient marché à
    l'identique avec un stagiaire humain. Le socle documentaire était pourtant à 100 % sur le
    sujet : la dérive n'est pas venue des faits, elle est venue de l'architecture.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"philosophy":"<la philosophie appliquée, en une phrase>","workingTitle":"<titre de travail de cette architecture>","rationale":"<pourquoi ce découpage sert ce lecteur>","chapterCount":<entier>,"chapterCountRationale":"<comment la matière se répartit sur ces chapitres — pas le choix de leur nombre, qui t'est donné>","readerJourney":"<le trajet du lecteur du premier au dernier chapitre>","chapters":[{"position":<entier>,"workingTitle":"…","promise":"…","keyIdea":"…","targetWords":<entier>,"openingHook":"…","dependsOn":[<entiers>]}],"totalTargetWords":<entier>,"risks":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `chapterCount` vaut exactement {{targetChapters}}, et `chapterCountRationale` explique la RÉPARTITION de la matière, pas le choix du nombre.
- La densité est ajustée au nombre de chapitres reçu, sans le remettre en cause.
- Chaque `targetWords` de chapitre est dans la fourchette du moule, ou l'écart figure dans
  `risks`.
- Aucun chapitre ne s'écarte de plus de 20 % de la moyenne.
- `totalTargetWords` est la somme réelle des chapitres, à 5 % près de {{chapterBodyWords}}.
- Chaque `dependsOn` ne cite que des positions antérieures.
- Chaque chapitre s'adosse à un thème présent dans l'inventaire des faits.
- La philosophie imposée est reconnaissable dans le découpage, pas seulement citée.
