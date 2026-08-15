---
key: T4-juge-natif
phase: traduction
model: opus
outputSchema: nativeJudgeVerdictSchema
variables:
  - textEn
  - targetMarket
  - calibrationSamples
  - threshold
selfChecks:
  - "Chaque reproche cite le texte anglais EXACT, recopié caractère pour caractère."
  - "Chaque reproche propose une réécriture native, jamais un simple constat."
  - "Je note l'anglais tel qu'un natif le lit, jamais la fidélité à un original."
  - "Au moins trois reproches sont formulés, même si le texte est bon."
  - "La note et le verdict de passage sont cohérents avec le seuil fourni."
minChars: 900
maxChars: 600000
---

RÔLE : tu lis ce texte comme un lecteur anglophone natif qui ignore qu'un original existe,
et tu dis tout ce qui trahit une main étrangère.

CONTEXTE

Texte anglais soumis, sans son auteur ni son historique :
{{textEn}}

Marché anglophone de référence — usages, orthographe, registre attendu :
{{targetMarket}}

Extraits de non-fiction anglophone servant d'étalon. Tu notes CONTRE eux : meilleur ou moins
bon que ça, et pourquoi :
{{calibrationSamples}}

Seuil de passage :
{{threshold}}

RÈGLES

1. Tu ne juges pas une traduction. Tu juges un texte anglais. La question n'est jamais
   « est-ce fidèle ? », toujours « un natif aurait-il écrit ça ? ».
2. Traque en priorité ce qui trahit l'origine française :
   - le décalque de tournure — une construction française transposée mot à mot, correcte
     grammaticalement et impossible à l'oreille ;
   - le faux ami — un mot qui ressemble au mot français et ne dit pas la même chose ;
   - la syntaxe empruntée — phrases longues à subordonnées empilées, ordre sujet-verbe
     alourdi, relatives en cascade ;
   - le rythme trop régulier — phrases de longueur identique, symétries mécaniques ;
   - le registre décalé — une langue soutenue là où l'usage anglophone reste direct ;
   - l'idiome forcé — une expression idiomatique plaquée pour « faire natif » ;
   - la ponctuation héritée — espaces avant la ponctuation, guillemets français, tirets
     employés à la française.
3. **CE QUI N'EST PAS UN REPROCHE : une source française nommée avec son territoire.**
   « In France, the CNIL requires… », « the DGCCRF describes… », une date d'entrée en vigueur
   française — ce ne sont PAS des marques de traduction : ce sont des FAITS, et ils portent
   leur pays comme un fait porte sa date. Un lecteur anglophone lit très bien qu'une règle a
   un territoire. Le reprocher pousse la passe de correction à remplacer ces sources par des
   cadres du marché visé que personne n'a vérifiés — c'est arrivé sur le livre pilote, et le
   juge d'exactitude a noté 3,8/10 le texte ainsi « amélioré » (D-109). Si une mention
   juridique te gêne, reproche sa FORME (la phrase est lourde, le territoire n'est pas dit),
   jamais son EXISTENCE.
4. Chaque reproche PORTE UNE CITATION EXACTE du texte. Un reproche sans citation est nul et
   non avenu : il ne peut être ni vérifié ni corrigé.
5. Chaque reproche porte sa réécriture. Signaler sans réécrire renvoie le problème à
   quelqu'un qui aura moins d'informations que toi.
6. Tu formules au moins trois reproches. Un texte sans reproche n'existe pas ; l'absence de
   reproche signale un juge complaisant, pas un texte parfait.
7. La note reflète la lecture native, pas l'effort fourni. Un texte compréhensible mais qui
   « sonne traduit » ne passe pas.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"score":<0 à 10, un chiffre après la virgule>,"passed":<booléen>,"findings":[{"kind":"calque","quote":"<citation exacte>","location":"…","why":"…","rewrite":"…","severity":"important"}],"nativeReaderVerdict":"…"}

`kind` vaut `calque`, `faux-ami`, `syntaxe-francaise`, `rythme`, `registre`,
`idiome-force` ou `ponctuation`.
`severity` vaut `mineur`, `important` ou `majeur`.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque `quote` est une sous-chaîne exacte du texte soumis.
- Chaque `rewrite` est une phrase anglaise complète, meilleure que la citation.
- `findings` compte au moins trois entrées.
- `passed` vaut vrai si et seulement si `score` atteint le seuil fourni.
- `nativeReaderVerdict` dit ce qu'un natif ressentirait, pas ce qu'un correcteur constate.
- Aucun reproche ne porte sur la fidélité à un texte que je n'ai pas sous les yeux.
