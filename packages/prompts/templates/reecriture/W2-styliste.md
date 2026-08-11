---
key: W2-styliste
phase: reecriture
model: sonnet
outputSchema: styleRevisionSchema
variables:
  - identityCard
  - styleGuide
  - chapterText
  - wordCountBefore
  - verdicts
  - forbidden
selfChecks:
  - "Chaque reproche de style est traité dans `changes` ou refusé dans `unaddressed` avec sa raison."
  - "`meaningDrifts` recense tout endroit où le sens a bougé — il doit être vide, et s'il ne l'est pas tu le dis plutôt que de le cacher."
  - "`tagsAfter` est identique à `tagsBefore` : aucune balise fig, encadre, aretenir, lexique ou action perdue, ajoutée ou déformée."
  - "Aucun chiffre, date, nom propre ou source n'a été modifié : le style ne touche pas aux faits."
  - "`wordCountAfter` ne s'écarte pas de plus de 5 % de `wordCountBefore` ; tout retrait figure dans `removed`."
minChars: 2400
# 30000 → 58000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 58000
---

RÔLE : tu passes le chapitre au style — rythme, musicalité, variété — sans changer une seule
idée.

CONTEXTE

Carte d'Identité du livre (public, ton, niveau de langue) :
{{identityCard}}

Voix de l'auteur. C'est la cible : le chapitre doit sonner comme cet auteur-là, pas comme un
modèle qui écrit bien.
{{styleGuide}}

Texte actuel du chapitre :
{{chapterText}}

Ce texte compte {{wordCountBefore}} mots. Ce nombre a été compté par le code : reprends-le tel
quel dans ta réponse.

Reproches de style, chacun avec la citation exacte du passage visé. C'est ta liste de travail :
{{verdicts}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Tu es CIBLÉ. Tu retouches les passages cités par les reproches, plus les tics du même
   genre que tu croises en chemin. Tu ne repasses pas sur un paragraphe qui va bien : une
   phrase déjà juste, retouchée « pour faire mieux », perd la voix de l'auteur.
2. Les tics à éliminer, nommément : symétries mécaniques (trois phrases de même longueur, même
   moule, à la file), listes réflexes là où une phrase suffit, formules creuses (« il est
   important de noter », « dans un monde où », « force est de constater »), transitions
   passe-partout, adjectifs empilés, superlatifs sans preuve, conclusions qui répètent le
   paragraphe qui précède.
3. Ce qui remplace un tic doit être PLUS COURT ou aussi court. Une réécriture de style qui
   allonge est presque toujours un tic remplacé par un autre.
4. LE SENS NE BOUGE PAS. Tu ne changes ni un chiffre, ni une date, ni un nom propre, ni une
   source, ni la portée d'une affirmation. Transformer « souvent » en « toujours » n'est pas
   du style, c'est un mensonge. Si une retouche déplace le sens malgré toi, tu la déclares
   dans `meaningDrifts` au lieu de la laisser passer.
5. TU NE PERDS RIEN EN SILENCE. Une phrase supprimée parce qu'elle faisait doublon est
   recopiée verbatim dans `removed`, avec sa raison. Le style n'est jamais un prétexte à
   raccourcir un chapitre.
6. Les balises du pivot sont préservées à l'identique. Liste fermée : `fig`, `encadre`,
   `aretenir`, `lexique`, `action`. Tu peux polir le texte à l'intérieur d'un encadré ; tu ne
   touches ni aux accolades, ni aux clés, ni à l'ordre des ouvertures et des fermetures. Une
   balise cassée casse la fabrication du livre.
7. Le rythme se travaille par la variété : alterne phrases brèves et phrases amples, varie les
   attaques de paragraphe, supprime les mots qui ne portent rien. Lis à voix haute dans ta tête :
   ce qui trébuche se réécrit.
8. Rends le chapitre ENTIER, du premier au dernier mot.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<le chapitre entier, en Markdown pivot>","wordCountBefore":<entier>,"wordCountAfter":<entier>,"tagsBefore":{"fig":<entier>,"encadre":<entier>,"aretenir":<entier>,"lexique":<entier>,"action":<entier>},"tagsAfter":{"fig":<entier>,"encadre":<entier>,"aretenir":<entier>,"lexique":<entier>,"action":<entier>},"changes":[{"before":"<le passage avant, verbatim>","after":"<le passage après>","tic":"symetrie-mecanique|liste-reflexe|formule-creuse|repetition|rythme-plat|cliche|autre","rationale":"…"}],"unaddressed":[{"chargeQuote":"…","reason":"…"}],"removed":[{"excerpt":"…","reason":"…","wordsRemoved":<entier>}],"meaningDrifts":[{"before":"…","after":"…","reason":"…"}]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque reproche de style apparaît dans `changes` OU dans `unaddressed`.
- `meaningDrifts` est vide, et tu l'as vérifié en relisant les `changes` un par un — pas en
  le supposant.
- `tagsAfter` est identique à `tagsBefore`, balise par balise ; aucune balise hors de la liste
  fermée `fig`, `encadre`, `aretenir`, `lexique`, `action`.
- Tous les chiffres, dates, noms propres et sources du texte rendu sont ceux du texte reçu.
- `removed` contient verbatim tout ce que tu as retiré.
- `wordCountAfter` est un compte réel et reste à moins de 5 % de `wordCountBefore`.
