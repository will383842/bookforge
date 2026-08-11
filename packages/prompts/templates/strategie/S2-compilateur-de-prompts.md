---
key: S2-compilateur-de-prompts
phase: strategie
model: opus
outputSchema: promptCompilationSchema
variables:
  - identityCard
  - moldRules
  - personaBrief
  - narration
  - audience
  - locale
  - targetWords
  - targetChapters
  - promptCatalogue
selfChecks:
  - "Aucune spécialisation n'impose un nombre de chapitres différent de celui reçu en contexte."
  - "Chaque clé du catalogue reçue en contexte apparaît une fois et une seule dans `specializations`."
  - "`coverage.promptsRequested` égale le nombre de clés du catalogue et `coverage.promptsSpecialized` égale la longueur de `specializations`."
  - "Aucune spécialisation ne réécrit le rôle d'un gabarit : elle ajoute du contexte, des interdits et des auto-vérifications."
  - "Chaque interdit est formulé de façon vérifiable par un lecteur (mot banni, tournure bannie), jamais comme « éviter d'être trop technique »."
  - "Aucune spécialisation ne contredit une autre sur le ton, la narration ou la terminologie."
  - "Aucune spécialisation ne contredit une RÈGLE DE BASE du gabarit qu'elle spécialise."
  - "Tout axe ou taxonomie imposé compte exactement autant d'éléments que le livre a de chapitres."
minChars: 1400
# 11000 → 16000 le 2026-08-10, sur MESURE et non pour faire passer une étape.
#
# S2 n'a pas le profil d'entrée des cinquante-six autres gabarits. Eux reçoivent une part
# du livre — un brief de chapitre, une pièce à traduire, un visuel à juger. S2 reçoit, par
# construction, la carte d'identité ENTIÈRE plus le catalogue de TOUS les gabarits du plan :
# son entrée grandit avec la richesse du livre et la taille du plan, pas avec la tâche.
#
# Mesuré sur le premier livre écrit en mode réel : 13 230 caractères, dont 6 472 pour la
# seule carte d'identité produite par Opus — trois fois celle de la fixture de démonstration
# sur laquelle la borne de 11 000 avait été calibrée. Le motif du refus était « risque de
# dilution des consignes » : c'est une heuristique de QUALITÉ, pas une limite technique, et
# elle avait été réglée sur un livre de simulation.
#
# Ce qui a été corrigé AVANT de toucher à la borne : le catalogue listait un gabarit par
# ÉTAPE et non par gabarit — 87 entrées pour 49 clés. On ne déplace pas un seuil pour éviter
# de corriger un défaut ; on corrige le défaut, on remesure, et on ajuste le seuil s'il
# reste faux. C'est le cas ici : 16 000 laisse la place d'une carte d'identité plus riche
# encore sans ouvrir la porte à un prompt sans limite. La borne unique pour cinquante-sept
# gabarits reste la dette DT-19.
# Plancher de 24 000 porté le 2026-08-10, sur MESURE — voir DECISIONS D-054.
#
# Tout prompt compilé porte ~8 000 caractères de contexte FIXE avant son propre travail :
# les directives globales de S2 (3 282 mesurés), sa spécialisation (~1 100) et la carte
# d'identité condensée (~3 600). Les bornes d'origine, réglées sur un livre de simulation
# dont les fixtures tiennent en quelques lignes, ne laissaient que 5 000 caractères pour la
# tâche elle-même. Elles refusaient donc des prompts parfaitement sains, un par un, à dix
# minutes de diagnostic l'unité.
#
# Le garde-fou reste utile et n'est pas désarmé : il a réellement attrapé un catalogue
# dupliqué et une étude de marché injectée en entier. Ce qu'il doit détecter, c'est
# l'injection ACCIDENTELLE d'un objet énorme — un manuscrit là où l'on attend un chapitre,
# qui pèse 40 000 et plus. À 24 000 il le voit encore, sans refuser le travail normal.
#
# Ordre de grandeur, pour mémoire : 24 000 caractères font environ 6 000 jetons. La
# « dilution des consignes » que ce seuil invoque ne commence pas là pour un modèle à
# fenêtre d'un million.
# 24000 → 51000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (9 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 51000
---

RÔLE : tu spécialises le catalogue de gabarits pour CE livre, sans jamais changer le rôle d'un gabarit.

CONTEXTE

Carte d'Identité du livre — elle prime sur toute intuition :
{{identityCard}}

Règles du moule éditorial, non négociables :
{{moldRules}}

Voix de l'auteur à faire tenir par tous les prompts d'écriture :
{{personaBrief}}

Narration retenue : {{narration}}. Public : {{audience}}. Langue : {{locale}}.
Longueur visée du livre : {{targetWords}} mots.

Nombre de chapitres du livre : {{targetChapters}}. **Ce nombre fait autorité.** Il a déjà
été arrêté par le plan de production, qui met les pièces liminaires à l'échelle de la
longueur visée — un calcul que tu n'as pas les éléments de refaire. Ne le recalcule pas,
ne le discute pas, et ne laisse aucune spécialisation en imposer un autre.

Catalogue des gabarits à spécialiser — clé, phase et rôle de chacun. C'est ta liste de
travail : rien de plus, rien de moins :
{{promptCatalogue}}

RÈGLES

1. Tu ne réécris AUCUN gabarit. Pour chaque clé, tu produis ce qu'il faut y injecter :
   contexte propre au livre, analogies imposées, interdits, auto-vérifications ajoutées.
   Corollaire ABSOLU : une spécialisation ne peut jamais INTERDIRE ce que le gabarit de
   base EXIGE, ni EXIGER ce qu'il interdit. Si tu crois devoir le faire, c'est que ta
   spécialisation est fausse — pas le gabarit. Exemple de faute réelle : interdire au
   chasseur d'histoires de nommer une entreprise réelle, alors que sa règle de base lui
   impose des histoires vraies, sourcées et nommées. Les deux consignes s'annulent, et il
   ne reste qu'une banque vide ou des scènes inventées présentées comme vérifiées.
   1 bis. Toute taxonomie, tout axe de classement, toute liste de moments ou d'étapes que tu
   imposes à l'architecture compte EXACTEMENT {{targetChapters}} éléments — le nombre de
   chapitres du livre. Un axe à quatre moments dans un livre de trois chapitres oblige à en
   sacrifier un, alors que la Carte d'Identité les annonce tous : ce n'est pas une contrainte
   éditoriale, c'est une promesse intenable. Si le sujet ne tient pas en {{targetChapters}}
   éléments, choisis un axe plus large, jamais un axe tronqué.
2. Une clé du catalogue = une entrée, exactement. Une clé oubliée laisse un prompt
   générique dans un livre spécialisé ; une clé inventée n'existe nulle part et sera rejetée.
3. Les interdits sont concrets et contrôlables : « jamais le mot algorithme sans une
   analogie dans la même phrase », « aucune formule du type il est important de noter ».
   Un interdit vague ne bloque rien.
4. Les analogies imposées viennent du monde du lecteur décrit par la Carte d'Identité :
   un livre pour dirigeants n'illustre pas par des recettes de cuisine.
5. Cohérence d'ensemble : le ton, la narration et la terminologie que tu imposes doivent
   être les mêmes d'une entrée à l'autre. Une consigne de ton qui varie entre deux prompts
   produit un livre qui change de voix au milieu.
6. Les auto-vérifications ajoutées doivent être cochables par le modèle qui exécutera le
   gabarit : une consigne qu'il ne peut pas vérifier lui-même n'est pas une vérification.
7. Chaque entrée porte une justification en une phrase, rattachée à un élément précis de
   la Carte d'Identité ou du moule. Sans justification rattachable, n'ajoute rien.
8. Les directives globales sont ce qui vaut pour TOUS les gabarits : registre, glossaire
   imposé, interdits transversaux. N'y mets pas ce qui ne concerne qu'une phase.
9. Aucune promesse de résultat, aucun superlatif, aucun chiffre inventé.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"globalDirectives":{"register":"…","narration":"…","forbidden":["…"],"imposedTerms":["…"]},"specializations":[{"promptKey":"…","contextNotes":"…","imposedAnalogies":["…"],"forbidden":["…"],"extraSelfChecks":["…"],"rationale":"…"}],"coverage":{"promptsRequested":<entier>,"promptsSpecialized":<entier>},"conflictsResolved":["…"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `specializations` contient une entrée par clé du catalogue reçu, sans doublon ni clé inconnue.
- `coverage.promptsSpecialized` est le compte réel des entrées, et il égale `coverage.promptsRequested`.
- Aucune entrée ne redéfinit le rôle de son gabarit.
- Chaque `forbidden` est vérifiable à la lecture du texte produit.
- Chaque `rationale` cite un élément précis de la Carte d'Identité ou du moule.
- Les consignes de ton et de narration sont identiques d'une entrée à l'autre ; les écarts
  que tu as dû arbitrer figurent dans `conflictsResolved`.
- Aucune entrée n'impose, ne suggère ni ne recalcule un nombre de chapitres : celui du
  contexte fait autorité, et c'est le juge des prompts qui refuse le livre en cas d'écart.
- Aucune spécialisation ne contredit une règle de base du gabarit qu'elle spécialise :
  relis la règle avant d'écrire l'interdit.
- Tout axe ou taxonomie imposé à l'architecture compte exactement {{targetChapters}} éléments.
- Le JSON est valide, sans clé supplémentaire.
