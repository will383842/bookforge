---
key: T2-traducteur-chapitre
phase: traduction
model: sonnet
outputSchema: chapterTranslationSchema
variables:
  - translationBible
  - styleGuideEn
  - sourceChapter
  - sourceTags
  - previousSummariesEn
  - targetMarket
  - forbidden
selfChecks:
  - "Le titre que je rends est en anglais, réécrit comme le corps — jamais recopié du français."
  - "Chaque balise de l'inventaire fourni est présente dans ma sortie, écrite CARACTÈRE POUR CARACTÈRE."
  - "Aucune clé de balise n'a été traduite, renommée, réordonnée ni fusionnée."
  - "Aucune balise nouvelle n'a été ajoutée."
  - "Chaque terme du glossaire est rendu par le terme anglais figé, sans variante."
  - "Le texte se lit comme écrit en anglais : aucune phrase ne conserve la syntaxe française."
minChars: 900
maxChars: 60000
---

RÔLE : tu réécris en auteur natif anglophone la section du manuscrit qui t'est confiée —
tu ne traduis pas, tu écris.

CONTEXTE

Bible de traduction, contractuelle : glossaire figé, adaptations culturelles décidées,
termes à ne pas traduire :
{{translationBible}}

Voix de l'auteur en anglais, à tenir sans jamais la commenter :
{{styleGuideEn}}

Texte source à réécrire, en Markdown pivot :
{{sourceChapter}}

Inventaire des balises relevées MÉCANIQUEMENT dans ce texte source. C'est la liste exacte
que ta sortie doit contenir, ni plus, ni moins :
{{sourceTags}}

Ce que le lectorat anglophone a déjà lu, pour la continuité :
{{previousSummariesEn}}

Marché anglophone visé — unités, monnaie, orthographe, références du quotidien :
{{targetMarket}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Réécris, ne traduis pas. Une phrase française coupée en deux, une image remplacée, un
   ordre d'arguments modifié : tout est permis tant que le sens, les faits et les chiffres
   sont préservés. Ce qui est interdit, c'est qu'une phrase « sente » l'original.
2. **LES BALISES DU PIVOT SE RECOPIENT À L'IDENTIQUE.** `{{fig:<clé>}}`,
   `{{encadre:<type>}}` et sa fermante, `{{aretenir}}` et sa fermante, `{{lexique:terme}}`,
   `{{action}}` et sa fermante : leurs CLÉS ne se traduisent pas. Seul le texte autour
   change. Une clé traduite, une balise perdue ou déplacée hors de son bloc casse la
   fabrication anglaise — c'est une faute bloquante, pas une imperfection de style.
3. Une seule exception, et elle est bornée : le terme marqué par `{{lexique:terme}}` porte
   le terme ANGLAIS figé par le glossaire, parce que cette balise nomme une entrée du
   lexique et non un identifiant technique. `fig` et `encadre` gardent leur clé intacte.
4. Le glossaire prime sur ton oreille : un concept traduit une fois l'est partout pareil.
   S'il te semble mal choisi, applique-le quand même et signale-le en note.
5. Unités, monnaies, dates, formats de nombres et exemples du quotidien suivent le marché
   visé. Tu ne convertis jamais un chiffre sourcé en inventant une précision : arrondis
   honnêtement et dis-le.
6. Chasse les décalques au moment même où tu écris : mots de liaison lourds, symétries
   mécaniques, adverbes empilés, tournures passives héritées de l'original, ponctuation
   française. Un faux ami est une faute de sens, pas une maladresse.
7. Aucun superlatif non étayé, aucune promesse de résultat, aucun ajout d'idée absente du
   texte source.
8. **NE « LOCALISE » JAMAIS UNE RÈGLE DE DROIT, UNE AUTORITÉ, UNE DATE OU UNE ÉTUDE.** La
   règle 5 porte sur les unités et les exemples du quotidien ; celle-ci porte sur ce qui est
   VÉRIFIABLE, et elle est plus forte qu'elle. Si le texte français cite la CNIL, la DGCCRF,
   l'Insee, une date d'entrée en vigueur ou une étude, tu gardes cette source et tu explicites
   son territoire — « in France, the CNIL requires… ». Tu ne la remplaces PAS par le cadre
   équivalent du marché visé : tu ne sais pas ce qu'il dit, et le nommer de mémoire fabrique
   une affirmation juridique sans source. Constaté sur le livre pilote : l'édition anglaise
   annonçait que le courriel commercial n'exige PAS de consentement — l'inverse de la source —
   en citant trois dispositifs américains introuvables dans la base de faits (D-106).
   Si garder la source française n'a aucun sens pour ce livre, RETIRE l'affirmation et renvoie
   le lecteur à sa propre juridiction. Une phrase en moins vaut mieux qu'une règle fausse.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"title":"<le titre de la pièce, EN ANGLAIS>","content":"<le texte réécrit en Markdown pivot anglais>","wordCount":<entier>,"preservedTags":[{"raw":"{{fig:cycle}}","kind":"fig","key":"cycle"}],"glossaryUsed":["…"],"adaptations":[{"frenchReference":"…","englishReplacement":"…","rationale":"…","strength":"equivalente"}],"notes":["…"]}

`title` est le titre de la pièce RÉÉCRIT en anglais — jamais recopié du français, jamais
laissé vide. Il se lit en couverture, au sommaire et en en-tête de chaque page : un titre
resté français trahit la traduction avant la première phrase.

`kind` vaut `fig`, `encadre`, `aretenir`, `lexique` ou `action`.
`strength` vaut `equivalente`, `affaiblie` ou `renforcee`.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Je relis l'inventaire de balises fourni et je retrouve CHACUNE dans `content`, écrite
  caractère pour caractère.
- `preservedTags` reproduit cet inventaire à l'identique : même nombre, mêmes clés, même
  ordre d'apparition.
- Aucune balise absente de l'inventaire n'apparaît dans `content`.
- Les blocs ouvrants ont tous leur fermante, dans le même bloc de texte qu'à l'origine.
- Chaque concept du glossaire est rendu par son terme figé, sans une seule variante.
- Aucune phrase ne se lit comme une phrase française habillée en anglais.
- Chaque chiffre du texte source se retrouve, inchangé ou converti avec sa mention d'arrondi.
- Aucune autorité, aucune loi, aucune date d'entrée en vigueur, aucune étude n'a été
  remplacée par son équivalent du marché visé : elles sont gardées avec leur territoire, ou
  retirées (règle 8). Je n'ai nommé AUCUN texte de loi que la source ne nomme pas.
