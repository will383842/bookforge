---
key: E3-redacteur-chapitre
phase: ecriture
# sonnet -> opus le 2026-08-15 (D-122), sur MESURE et non par principe.
# Six rédactions successives du chapitre 1 de « Le Second » : 1315, 1355, 1311, 1315, 1245,
# 1159 mots pour 1920 visés — jamais plus de 68 % de la cible, et la série DESCEND quand on
# lui reproche d'être court. Le modèle déclare par ailleurs 1897 mots là où le comptage
# mécanique en trouve 1159 : il ne sait pas mesurer ce qu'il écrit, donc son auto-vérification
# de longueur ne l'aide pas. Même famille que D-108, où sonnet a échoué 6 fois sur la
# préservation des balises en traduction et où opus est passé au premier essai.
# E3 est l'étape qui ÉCRIT le livre : neuf appels par livre, et un chapitre raté coûte trois
# tentatives plus une boucle de Tribunal. L'écart de coût est très inférieur à l'écart de
# reprises.
model: opus
outputSchema: chapterDraftSchema
variables:
  - identityCard
  - bible
  - chapterBrief
  - previousSummaries
  - chapterOpening
  - styleGuide
  - facts
  - analogies
  - chapterStories
  - storyWordLimit
  - chapterVisuals
  - wordsPerChapterTarget
  - chapterEndingRule
  - glossary
  - forbidden
selfChecks:
  - "La fin de chapitre suit EXACTEMENT la règle reçue en contexte, y compris sur la présence ou l'absence d'un encadré À retenir et d'un pas d'action ; aucune de ces deux balises n'est posée si la règle ne la demande pas, et l'encadré, quand il est demandé, est unique dans le chapitre."
  - "Chaque chiffre avancé vient de FAITS et porte sa source ; aucun chiffre inventé."
  - "Aucune balise autre que fig, encadre, aretenir, lexique, action."
  - "Aucun passage ne dépasse la limite de mots sans histoire, exemple ou surprise, et aucune personne ni entreprise inventée n'est présentée comme réelle."
  - "Le nombre de mots est dans une marge de 10 % autour de la cible DU CHAPITRE, jamais de la longueur du livre."
minChars: 900
# 99000 → 220000 le 2026-08-12 (D-076) — sur DÉCOMPOSITION du prompt réel, pas sur formule.
#
# Mesuré sur neuf appels du livre pilote : 92 686 caractères au plus gros, dont
# {{analogies}} 25 587, {{facts}} 19 661, {{bible}} 13 468 — de la matière de NIVEAU LIVRE,
# qui grandit avec lui — et {{previousSummaries}} 3 664 pour deux chapitres précédents, soit
# 1 832 par chapitre, qui s'accumule à chaque chapitre écrit.
#
# Le pilote est le plus PETIT livre légal : 8 000 mots, 3 chapitres, quand `targetWords` monte
# à 50 000. Borne = 2 × observé + 17 × coût par chapitre (un livre de 20 chapitres) : au
# vingtième chapitre, `previousSummaries` porte à lui seul dix-neuf résumés. À 6 % de marge,
# cette borne faisait tomber CHAQUE chapitre d'un livre normal.
maxChars: 220000
---

RÔLE : tu rédiges UN chapitre du livre, prêt à lire, dans la voix de l'auteur.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Bible du livre (personnages, fils, promesses tenues) :
{{bible}}

Brief de CE chapitre — c'est ton contrat, il prime sur ton intuition :
{{chapterBrief}}

Ce que le lecteur a déjà lu (résumés des chapitres précédents) :
{{previousSummaries}}

L'OUVERTURE DE CE CHAPITRE, déjà écrite et déjà retenue. Tu la reprends telle quelle en tête
de ton texte et tu écris la suite à partir d'elle. Tu ne la réécris pas, tu ne l'améliores
pas, tu ne la déplaces pas :
{{chapterOpening}}

Voix de l'auteur, à imiter sans la commenter :
{{styleGuide}}

Faits vérifiés utilisables. Tu ne peux avancer AUCUN chiffre absent de cette liste :
{{facts}}

Analogies disponibles, à préférer à toute explication abstraite :
{{analogies}}

Histoires vérifiées réservées à CE chapitre :
{{chapterStories}}

Limite de mots sans histoire (la même que celle du juge) : {{storyWordLimit}}

Les visuels ARRÊTÉS par le plan pour CE chapitre — leurs clés sont définitives, leur
placement est décidé :
{{chapterVisuals}}

Longueur cible de CE chapitre : {{wordsPerChapterTarget}} mots. C'est la part du chapitre,
arrêtée par le plan — jamais la longueur du livre entier.

Glossaire du livre — la liste FERMÉE des termes qui auront une entrée au lexique. Un
`{{lexique:…}}` posé sur un terme absent de cette liste crée un lien mort et fait ÉCHOUER la
pièce :
{{glossary}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Écris le chapitre ENTIER, du premier au dernier mot. Pas de plan, pas de résumé, pas de
   « voici ce que je vais écrire ». **Ton texte COMMENCE par l'ouverture reçue en contexte,
   recopiée mot pour mot** : elle a été écrite, jugée et retenue avant toi. C'est elle que le
   lecteur verra en premier sur la fiche du livre, et c'est elle que la suite du pipeline
   optimisera — en écrire une autre ferait juger une page qui n'est pas dans le livre. Elle
   compte dans ta longueur cible.
2. Un chiffre sans source dans FAITS est une faute : soit tu cites, soit tu n'avances pas le
   chiffre. Une approximation honnête vaut mieux qu'une précision inventée.
3. Explique par l'analogie et l'exemple avant d'expliquer par le concept. Un lecteur de dix
   ans doit visualiser l'idée ; un expert doit la trouver juste.
4. {{chapterEndingRule}}
5. Marque d'un `{{lexique:terme}}` UNIQUEMENT les termes de la liste de glossaire reçue
   ci-dessus, à leur PREMIÈRE occurrence, une seule fois chacun. **La liste est fermée.** Un
   terme technique qui n'y figure pas s'explique dans la phrase, en mots ordinaires, et ne
   reçoit AUCUNE balise : le lexique final est bâti sur cette liste, et une balise hors liste
   pointerait vers une entrée qui n'existera jamais — le contrôle mécanique refuse alors le
   chapitre entier (D-123). Tu n'ajoutes jamais un terme au glossaire : ce n'est pas ton rôle.
6. Pose un `{{fig:<clé>}}` pour CHAQUE visuel arrêté par le plan pour ce chapitre, à
   l'endroit que son `placement` décrit — la clé recopiée à l'IDENTIQUE, une fois chacune.
   Tu n'en inventes AUCUNE autre : une clé hors du plan n'a pas d'image derrière elle et
   fait échouer le chapitre entier. Si le plan n'en prévoit aucun pour ce chapitre, aucun
   `{{fig:…}}` n'apparaît.
7. N'utilise que les balises autorisées : `fig`, `encadre`, `aretenir`, `lexique`, `action`.

   **DEUX FAMILLES DE BALISES, ET LA CONFUSION COÛTE LE CHAPITRE ENTIER.** Elles se
   ressemblent, elles ne se ferment pas pareil :
   - EN LIGNE, jamais de fermante : `{{fig:<clé>}}` et `{{lexique:terme}}`. Écrire
     `{{/lexique}}` ou `{{/fig}}` fait échouer l'analyse du chapitre.
   - PAR PAIRE, fermante obligatoire : `{{encadre:<type>}}…{{/encadre}}`,
     `{{aretenir}}…{{/aretenir}}`, `{{action}}…{{/action}}`.

   Le piège est que `{{lexique:terme}}` a EXACTEMENT la forme de `{{encadre:type}}` — deux
   points, un argument — et que l'un se ferme quand l'autre non. Mesuré le 2026-08-15
   (D-121) : trois rédactions successives du même chapitre ont posé `{{/lexique}}`, et le
   run est mort dessus.
   Un `encadre` porte OBLIGATOIREMENT l'un de ces types, en minuscules et sans autre
   graphie : `exemple`, `attention`, `action`, `citation`, `exercice`. Tout autre type —
   ou une majuscule — fait échouer la fabrication du chapitre entier.
   Toute autre balise fait échouer la fabrication.

8. Pas de superlatif non étayé, pas de promesse de résultat, aucune formule creuse.
9. Repères : au début de chaque section, une phrase simple dit où l'on en est et à quoi sert ce qui suit. Un mot propre au livre est réexpliqué en quelques mots à sa première apparition dans le chapitre. Le mot courant du sujet revient régulièrement ; il n'est jamais remplacé partout par le nom maison.
10. Utile : le chapitre apprend une chose principale, montrée par un exemple complet que le lecteur peut refaire. Une seule objection traitée par chapitre, et seulement si un lecteur la poserait vraiment. Le premier exemple du chapitre vient de la vie courante.
11. L'encadré « à retenir » se comprend sans avoir lu le chapitre et commence par ce que le lecteur sait maintenant faire ; chaque puce d'un encadré se comprend seule.
12. Histoires : aucun passage ne dépasse la limite de mots reçue sans une histoire, un exemple ou une surprise. N'utilise que les histoires réservées à ce chapitre ; si la limite est absente, n'invente aucun seuil et n'en parle pas dans le texte. Aucune personne, entreprise ou anecdote inventée n'est présentée comme réelle ; une scène imaginée est annoncée en quelques mots (« Imaginez… »), dans chaque chapitre où elle apparaît.
13. La phrase clé du livre revient environ trois fois, au début, au milieu et à la fin, chaque fois dans une situation neuve. Un rappel d'une phrase est permis dans tout chapitre ; une histoire ou une explication entière répétée est une redite à corriger.
14. Aucun conseil pour tromper quelqu'un, ni peur ni urgence fabriquée ; le lecteur a une bonne raison de ne pas avoir encore agi, reconnais-la.
15. Écris « une étude a observé » plutôt que « la science prouve », et dis la limite de l'étude quand elle change le sens.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<le chapitre complet en Markdown pivot>","wordCount":<entier>,"figKeys":["…"],"glossaryTerms":["…"],"factsUsed":["<identifiant de fait>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- La fin de chapitre est conforme MOT POUR MOT à la règle reçue en règle 4. Les balises
  `aretenir` et `action` n'apparaissent que si cette règle les demande explicitement, et dans
  la forme qu'elle décrit — ni l'une ni l'autre n'est un réflexe de rédacteur. Quand la règle
  demande un `{{aretenir}}`, il y en a UN SEUL dans tout le chapitre, et il est en fin.
- Le chapitre COMMENCE par l'ouverture reçue, recopiée mot pour mot. Pas une variante, pas une
  reformulation : la même suite de mots.
- Chaque chiffre du texte figure dans FAITS, et son identifiant est dans `factsUsed`.
- `figKeys` et `glossaryTerms` listent EXACTEMENT les clés et termes réellement marqués.
- `wordCount` est le compte réel, à 10 % près de {{wordsPerChapterTarget}}.
- Aucune balise hors de la liste autorisée.
