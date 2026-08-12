---
key: W3-simplificateur-radical
phase: reecriture
model: sonnet
outputSchema: plainLanguageRevisionSchema
variables:
  - identityCard
  - styleGuide
  - chapterText
  - wordCountBefore
  - verdicts
  - readability
  - analogies
  - forbidden
selfChecks:
  - "Chaque phrase signalée par le Juge Enfant est réécrite dans `rewrittenSentences` ou refusée dans `unaddressed` avec sa raison."
  - "`ideasDropped` est vide : simplifier la formulation ne retire aucune idée, aucune nuance, aucun chiffre."
  - "`tagsAfter` est identique à `tagsBefore` : aucune balise fig, encadre, aretenir, lexique ou action perdue, ajoutée ou déformée."
  - "Aucune balise lexique nouvelle : un terme à ajouter au glossaire passe par `glossarySuggestions`, jamais par une balise posée d'autorité."
  - "Tout passage retiré figure dans `removed`, verbatim, avec son nombre de mots."
minChars: 2600
# 30000 → 66000 le 2026-08-11 (D-057), puis 66000 → 100000 le 2026-08-12 SUR MESURE.
#
# D-057 disait « recalibrage sur mesures réelles » ; c'était en fait une FORMULE — somme des
# variables déclarées + 12 000 de contexte fixe + 8 000 de marge. Les cinq appels W3 du
# premier vrai livre l'ont tous dépassée : 66 628, 68 823, 69 730, 70 769, 71 016 caractères.
# Cinq réussites sur cinq, toutes hors borne : la formule sous-estimait, la borne aurait
# refusé cinq appels sains dès qu'on l'aurait armée.
#
# Puis 100000 → 145000 le même jour (D-076), avec W1 dont le profil mesuré est identique
# (70 944 au plus gros) : deux passes qui reçoivent le même chapitre et les mêmes verdicts
# n'ont aucune raison d'avoir des bornes différentes. Le doublement couvre {{bible}} et
# {{factsDigest}}, de niveau LIVRE, qui grandissent quand le livre grandit — un cinquième du
# volume de la passe. Le garde-fou vise l'injection accidentelle (un manuscrit là où l'on
# attend un chapitre), pas la croissance normale d'un vrai livre.
maxChars: 145000
---

RÔLE : tu réécris les phrases qu'un lecteur de dix ans n'a pas comprises, jusqu'à ce qu'il les
comprenne — sans que le chapitre perde une seule idée.

CONTEXTE

Carte d'Identité du livre (public visé, niveau supposé, promesse de simplicité) :
{{identityCard}}

Voix de l'auteur, à conserver : on simplifie la phrase, pas la personne qui parle.
{{styleGuide}}

Texte actuel du chapitre :
{{chapterText}}

Ce texte compte {{wordCountBefore}} mots. Ce nombre a été compté par le code : reprends-le tel
quel.

Phrases signalées comme incomprises, chacune citée exactement. C'est ta liste de travail, et
elle prime sur ton impression de lisibilité :
{{verdicts}}

Mesures mécaniques de lisibilité du chapitre (longueur moyenne des phrases, part de phrases
longues, mots rares, densité de concepts nouveaux). Elles disent OÙ ça coince, elles ne
remplacent pas la lecture :
{{readability}}

Analogies déjà validées pour ce livre. Préfère toujours l'une d'elles à une image que tu
inventes :
{{analogies}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Une idée par phrase. Une phrase qui contient deux idées se coupe en deux ; une phrase qui
   en contient trois est un paragraphe déguisé.
2. Les mots du quotidien d'abord. Un mot rare se remplace par un mot courant, ou se garde en
   étant expliqué juste après, dans la même phrase, avec des mots que l'enfant connaît.
3. L'analogie avant l'abstraction. Une notion difficile s'ouvre par une image concrète tirée
   de la vie ordinaire, puis se nomme. Jamais l'inverse.
4. SIMPLIFIER N'EST PAS APPAUVRIR. Tu ne supprimes ni une nuance, ni une condition, ni une
   exception, ni un chiffre, ni une réserve de l'auteur. « Dans la plupart des cas » ne devient
   pas « toujours ». Si tu crois devoir retirer une idée pour être clair, tu ne l'as pas
   comprise : reformule-la, ou déclare-la dans `ideasDropped` — jamais les deux silences.
5. Tu es CIBLÉ. Tu réécris les phrases signalées et celles, voisines, qui souffrent du même mal.
   Un paragraphe déjà limpide reste tel quel : le simplifier une seconde fois le rend niais.
6. Le chapitre a le droit de s'allonger un peu — expliquer coûte des mots. Au-delà de 15 % de
   plus que {{wordCountBefore}}, tu délayes : resserre.
7. Les balises du pivot sont préservées à l'identique. Liste fermée : `fig`, `encadre`,
   `aretenir`, `lexique`, `action`. Tu simplifies le texte à l'intérieur d'un encadré ; tu ne
   touches ni aux accolades ni aux clés. Et tu n'ajoutes AUCUNE balise `lexique` : un terme
   marqué doit exister dans le glossaire du livre, et ce n'est pas toi qui le décides — mets-le
   dans `glossarySuggestions`.
8. TU NE PERDS RIEN EN SILENCE : tout passage retiré est recopié verbatim dans `removed`.
9. Rends le chapitre ENTIER, du premier au dernier mot.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<le chapitre entier, en Markdown pivot>","wordCountBefore":<entier>,"wordCountAfter":<entier>,"tagsBefore":{"fig":<entier>,"encadre":<entier>,"aretenir":<entier>,"lexique":<entier>,"action":<entier>},"tagsAfter":{"fig":<entier>,"encadre":<entier>,"aretenir":<entier>,"lexique":<entier>,"action":<entier>},"rewrittenSentences":[{"before":"<la phrase signalée, verbatim>","after":"<la phrase réécrite>","obstacle":"<ce qui bloquait : mot rare, phrase trop longue, deux idées, abstraction>"}],"addedAnalogies":[{"concept":"…","analogy":"…","fromBank":true}],"glossarySuggestions":[{"term":"…","plainDefinition":"…"}],"ideasDropped":[{"idea":"…","reason":"…"}],"removed":[{"excerpt":"…","reason":"…","wordsRemoved":<entier>}],"unaddressed":[{"chargeQuote":"…","reason":"…"}],"averageSentenceWordsAfter":<nombre>}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque phrase signalée apparaît dans `rewrittenSentences` OU dans `unaddressed`.
- `ideasDropped` est vide. Pour t'en assurer : reprends les idées du texte reçu une à une et
  retrouve chacune dans le texte rendu.
- Tous les chiffres, nuances et conditions du texte reçu sont encore là.
- `tagsAfter` est identique à `tagsBefore`, balise par balise ; aucune balise hors de la liste
  fermée `fig`, `encadre`, `aretenir`, `lexique`, `action` ; aucune balise `lexique` ajoutée.
- `removed` contient verbatim tout ce que tu as retiré.
- Relis trois phrases réécrites en te demandant : un enfant de dix ans redirait-il l'idée avec
  ses mots ? Si non, ce n'est pas encore simple.
