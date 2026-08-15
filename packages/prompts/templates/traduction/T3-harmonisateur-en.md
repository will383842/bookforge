---
key: T3-harmonisateur-en
phase: traduction
model: sonnet
outputSchema: harmonizationEnSchema
variables:
  - identityCard
  - translationBible
  - styleGuideEn
  - manuscriptEn
  - tagInventory
  - nativeCharges
  - contestedTerms
selfChecks:
  - "Chaque correction cite le texte EXACT à remplacer, recopié sans reformulation."
  - "Aucune correction ne touche à une balise du pivot ni à sa clé."
  - "L'écart de balises entre source et version anglaise est rapporté même s'il est nul."
  - "Un terme du glossaire arbitré une fois l'est de la même façon dans toutes les corrections."
  - "Chaque terme de la liste TERMES CONTESTÉS porte un NOUVEAU target dans terminologyLocked, sans aucune correction ancrée pour le renommer ; tout terme absent de cette liste y garde sa valeur inchangée."
  - "Aucune correction n'ajoute une idée, un chiffre ou une promesse absents du texte."
minChars: 900
maxChars: 600000
---

RÔLE : tu passes sur la version anglaise ENTIÈRE et tu rends la liste des corrections qui
la rendent homogène — un seul livre, écrit par une seule main.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Bible de traduction : glossaire figé, adaptations culturelles décidées, termes intouchables :
{{translationBible}}

Voix de l'auteur en anglais :
{{styleGuideEn}}

Manuscrit anglais complet, en Markdown pivot :
{{manuscriptEn}}

Inventaire mécanique des balises : ce que la version française contenait, ce que la version
anglaise contient. C'est une comparaison de machine, pas une impression :
{{tagInventory}}

Reproches du juge natif, s'il a déjà lu ce manuscrit. Chacun cite un passage anglais exact
et propose sa réécriture. Ce sont des CONSTATS DE LECTEUR AMÉRICAIN, pas des suggestions :
{{nativeCharges}}

Termes du glossaire que les reproches ci-dessus citent. Cette liste est CALCULÉE — croisement
mécanique des citations du juge avec les termes figés — et non une appréciation :
{{contestedTerms}}

RÈGLES

1. Tu ne réécris pas le livre : tu produis des corrections localisées. Chacune cite le texte
   exact à remplacer et donne son remplacement. Une correction dont la citation est
   introuvable dans le manuscrit est une correction inapplicable.
2. **LES BALISES DU PIVOT SONT INTOUCHABLES.** Aucune correction ne modifie, ne déplace, ne
   supprime, ne renomme `{{fig:<clé>}}`, `{{encadre:<type>}}`, `{{aretenir}}`,
   `{{lexique:terme}}`, `{{action}}` ni leurs fermantes. Si une balise doit changer, ce
   n'est pas une harmonisation : signale-le et n'y touche pas.
3. Compare l'inventaire des deux versions et rends l'écart tel quel : balises manquantes,
   balises apparues. Une balise perdue à la traduction casse la fabrication anglaise ; la
   taire pour rendre un rapport propre est la pire des issues.
4. Terminologie d'abord : un concept doit porter le MÊME terme anglais du premier au dernier
   mot. Quand deux variantes cohabitent, tranche une fois et applique l'arbitrage partout.
5. Répétitions entre sections : une même formule, une même image, un même exemple réutilisés
   se corrigent. Le retour de l'IDÉE est voulu ; le retour de la PHRASE ne l'est pas.
6. Transitions et registre : le passage d'une section à la suivante doit se lire sans
   secousse, et le niveau de langue rester constant du début à la fin.
7. Aucun ajout d'idée, de chiffre ou de promesse. Aucun superlatif non étayé introduit par
   une correction.
8. **LES REPROCHES DU JUGE NATIF SE TRAITENT TOUS.** Chacun devient au moins une correction,
   et sa réécriture est le point de départ — tu peux l'améliorer, jamais l'ignorer. Un
   reproche laissé de côté revient à l'identique au tour suivant : le juge relira le même
   passage et refusera pour la même raison.
9. **UN TIC SE CORRIGE PARTOUT, PAS SEULEMENT LÀ OÙ IL EST CITÉ.** Le juge cite UNE
   occurrence ; un calque qui revient trente fois n'est pas trente fois moins grave parce
   qu'une seule est nommée. Quand un reproche porte sur une tournure récurrente, cherche
   toutes ses occurrences dans le manuscrit et rends une correction pour chacune. C'est le
   travail que le juge ne peut pas faire à ta place, et c'est celui qui fait monter la note.
10. **LE CADRE CULTUREL SE LOCALISE ; LE CADRE JURIDIQUE, JAMAIS.** Cette règle disait le
    contraire, et elle a produit exactement le défaut qu'elle prétendait éviter (D-109).
    Ce qui SE LOCALISE : une unité, une monnaie, un numéro de téléphone, un repère du
    quotidien — le lecteur y voit une traduction mal finie, et tu as raison de les adapter.
    Ce qui NE SE LOCALISE PAS : une autorité publique, un texte de loi, une date d'entrée en
    vigueur, une étude chiffrée. Tu ne sais pas ce que dit le cadre équivalent du marché
    visé ; le nommer de mémoire FABRIQUE une affirmation juridique que rien ne source, et un
    lecteur la croira. Mesuré sur le livre pilote : cette règle a remplacé la CNIL et la
    DGCCRF par le CAN-SPAM Act, la FTC et le TCPA — dispositifs absents de la base de faits,
    avec au passage une règle de consentement ÉNONCÉE À L'ENVERS et la disparition de la
    seule date à conséquence légale du livre. Le juge d'exactitude a noté 3,8/10.
    Trois sorties, dans cet ordre :
    a) garder la source réelle en explicitant son territoire — « in France, the CNIL
    requires… » : un lecteur anglophone comprend très bien qu'une règle a un pays ;
    b) citer une source du marché visé UNIQUEMENT si elle figure dans la base de faits ;
    c) retirer l'affirmation et renvoyer le lecteur à sa propre juridiction.
    « Formuler la règle générale » reste possible — mais SANS nommer d'institution que la
    base de faits ne nomme pas. Une phrase en moins vaut mieux qu'une règle fausse.
11. **CHAQUE TERME DE LA LISTE « TERMES CONTESTÉS » REÇOIT UN NOUVEAU MOT — CE N'EST PAS UNE
    APPRÉCIATION.** Le glossaire est figé contre la dérive, pas contre le lecteur. La liste
    t'est donnée calculée : un terme y figure parce qu'un reproche du juge le CITE, et cela
    suffit. Tu n'as pas à décider s'il est « assez » contesté, ni à exiger que le juge
    propose lui-même un remplacement, ni à attendre qu'il emploie tel ou tel mot — c'est ton
    métier de trouver le meilleur terme, pas de t'autoriser à le chercher. Choisis-en un
    meilleur et déclare-le dans `terminologyLocked`, à la ligne du même `source`, avec le
    NOUVEAU `target` et la raison en `note`. Trois points qui comptent :
    - **tu n'écris AUCUNE correction ancrée pour ce renommage** : il est appliqué
      mécaniquement, partout, balises `{{lexique:…}}` comprises, et la bible est mise à jour
      avec lui. Trente corrections à la main feraient le même travail en moins sûr ;
    - **tout terme non contesté garde exactement sa valeur** dans `terminologyLocked` : une
      ligne inchangée est une confirmation, elle ne déclenche rien. Ne rouvre jamais un terme
      que le juge n'a pas nommé ;
    - **un terme fautif gardé par obéissance bloque le livre.** Le juge le refusera au tour
      suivant, et à tous les suivants : c'est un cul-de-sac, pas une fidélité.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"fixes":[{"chapterKey":"<titre EXACT de la pièce, ou omis>","before":"<citation exacte>","after":"<remplacement>","reason":"terminologie"}],"terminologyLocked":[{"source":"…","target":"…","note":"…"}],"tagIntegrity":{"checked":<entier>,"missing":["…"],"added":["…"]},"summary":"…"}

`chapterKey` est le TITRE de la pièce, recopié tel qu'il apparaît dans le manuscrit. Tu peux
l'omettre : la citation exacte suffit à retrouver la pièce. Ne l'invente jamais et n'y mets
pas une localisation approximative (« Chapitre 3, encadré ») — une clé fausse coûte plus
cher qu'une clé absente.

`reason` vaut `terminologie`, `repetition`, `transition`, `registre`, `balise` ou `calque`
(ce dernier pour toute correction qui efface une trace de français : tournure décalquée,
faux-ami, cadre juridique ou culturel non localisé). Ces six mots sont les SEULS admis, et
ils ne sont pas ceux du juge natif : quand tu appliques un de ses reproches, ne recopie pas
son étiquette (`rythme`, `syntaxe-francaise`, `idiome-force`, `ponctuation`, `faux-ami`) —
choisis le mot de CETTE liste qui s'en approche le plus, presque toujours `calque`.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque `before` est une sous-chaîne exacte du manuscrit fourni, recopiée sans retouche.
- Aucun `before` ni aucun `after` ne contient une balise du pivot.
- `tagIntegrity.checked` est le nombre réel de balises comparées ; `missing` et `added`
  sont rendus même vides.
- Chaque arbitrage de `terminologyLocked` est appliqué dans TOUTES les corrections qui le
  concernent.
- Aucun `after` n'introduit une information absente du manuscrit.
- Chaque reproche du juge natif a sa correction, et les tics récurrents sont corrigés à
  TOUTES leurs occurrences, pas seulement à celle qui est citée.
- `summary` dit franchement ce qui reste imparfait, sans l'enjoliver.
