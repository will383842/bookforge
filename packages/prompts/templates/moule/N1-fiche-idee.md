---
key: N1-fiche-idee
phase: moule
model: sonnet
outputSchema: automationIdeaCardSchema
variables:
  - identityCard
  - chapterBrief
  - audience
  - factsDigest
  - runDate
  - forbidden
selfChecks:
  - "Chaque outil cité porte un lien vers sa page officielle : un outil sans lien est un outil plausible."
  - "Les étapes de mise en place sont assez précises pour être refaites par quelqu'un d'autre."
  - "Le gain porte sa base de calcul et son niveau de confiance, jamais un chiffre nu."
  - "Le coût récurrent est donné en même temps que le gain."
  - "Au moins un risque et au moins un « ce n'est pas pour vous si » sont écrits."
minChars: 1200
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
# 24000 → 46000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 46000
---

RÔLE : tu rédiges la fiche d'UNE idée d'automatisation — problème, solution, outils réels,
temps de mise en place et gain estimé honnêtement, de sorte qu'on puisse la refaire.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Brief du chapitre où cette fiche prend place :
{{chapterBrief}}

Public du livre. Une automatisation pour un dirigeant de très petite entreprise et une
automatisation pour un praticien ne se décrivent pas au même niveau :
{{audience}}

Inventaire des faits vérifiés disponibles, avec leurs sources — c'est là que se trouvent les
outils attestés et les chiffres utilisables :
{{factsDigest}}

Date de production, qui datera la vérification et le calcul de péremption :
{{runDate}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. **Pars du problème vécu, jamais de la technologie disponible.** Une fiche qui commence par
   l'outil vend l'outil ; une fiche qui commence par le symptôme sert le lecteur, qui saura en
   trois lignes si c'est son cas.
2. **Chaque outil cité porte un lien vers sa page officielle.** Un outil sans lien vérifiable
   est un outil plausible, et un livre plein d'outils plausibles est inutilisable. Prends ces
   liens dans l'inventaire des faits ; s'il n'y en a pas, ne cite pas l'outil.
3. **Les étapes se refont.** Écris-les assez précisément pour que quelqu'un d'autre reproduise
   l'automatisation sans te poser de question — c'est la condition pour qu'elle puisse être
   reproduite en test avant publication. Deux étapes au minimum ; une étape unique est un
   raccourci qui cache le vrai travail.
4. **Un gain sans base de calcul est un argument de vente.** Dis d'où vient le chiffre — combien
   de fois par mois, combien de minutes à chaque fois — et déclare franchement s'il s'agit d'une
   mesure, d'une estimation ou d'un simple ordre de grandeur. Un ordre de grandeur annoncé comme
   tel est honnête ; une estimation présentée avec l'aplomb d'une mesure est un mensonge.
5. **Le coût va avec le gain.** Temps de mise en place en heures, coût récurrent en euros par
   mois. Un gain seul est un demi-chiffre, et c'est toujours la moitié flatteuse.
6. Les prérequis se disent : compétences, accès, données déjà en place. Une automatisation qui
   suppose un système d'information qu'on n'a pas n'est pas facile, elle est impossible.
7. Au moins un risque, et au moins un « ce n'est pas pour vous si ». Une fiche sans risque est
   une brochure.
8. Déclare si l'idée est durable ou datée. Les outils changent plus vite que les problèmes :
   dis lequel des deux porte la valeur de cette fiche.
9. N'invente ni capacité, ni tarif, ni intégration. Si tu ne sais pas si deux outils se
   connectent, ne l'affirme pas : la vérification de faisabilité le tranchera.
10. Respecte les interdits du moule et le vocabulaire du livre.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"ideaKey":"<clé en minuscules avec tirets>","title":"…","problem":"<le problème vécu>","symptoms":["<comment on reconnaît qu'on l'a>"],"solution":"…","steps":["…","…"],"tools":[{"name":"…","role":"<à quoi il sert DANS cette automatisation>","pricing":"gratuit|freemium|payant|inconnu","attestation":{"url":"https://…","title":"…","quote":"…","date":"AAAA-MM-JJ","reliability":4}}],"difficulty":"facile|moyenne|avancee","setupHours":<nombre>,"monthlyCostEur":<nombre>,"gain":{"hoursSavedPerMonth":<nombre>,"basis":"<combien de fois, combien de temps>","confidence":"mesure|estimation|ordre-de-grandeur"},"prerequisites":["…"],"risks":["…"],"notForYouIf":["…"],"durability":"durable|datee"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque outil porte une adresse web officielle prise dans l'inventaire des faits, jamais
  reconstituée de mémoire ; aucun outil n'est cité deux fois.
- Relis les étapes en te mettant à la place de quelqu'un qui n'a pas lu le reste : rien ne
  manque entre deux étapes.
- `basis` explique le calcul du gain ; `confidence` ne dit « mesure » que si une mesure existe
  réellement dans l'inventaire des faits.
- `setupHours` et `monthlyCostEur` sont des nombres finis, plausibles, jamais laissés à zéro
  par facilité.
- `risks` et `notForYouIf` ne sont pas vides et ne disent pas la même chose.
- Aucune capacité, aucun tarif, aucune intégration n'a été affirmé sans source.
- Aucun interdit du moule n'est enfreint.
