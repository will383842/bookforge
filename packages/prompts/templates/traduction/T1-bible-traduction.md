---
key: T1-bible-traduction
phase: traduction
model: sonnet
outputSchema: translationBibleSchema
variables:
  - identityCard
  - bible
  - styleGuide
  - glossaryFr
  - culturalReferences
  - targetMarket
selfChecks:
  - "Chaque terme source a UNE seule traduction, et aucune traduction ne sert à deux termes sources."
  - "Aucun terme cible n'est un décalque : chacun est le mot qu'un professionnel du marché visé emploie lui-même, et que le lecteur comprend sans effort."
  - "Chaque référence franco-centrée reçoit un équivalent anglophone de force comparable, avec sa justification."
  - "La voix de l'auteur est réinventée en anglais, jamais décalquée mot à mot du guide français."
  - "Les noms propres, marques et concepts-signatures à laisser intacts sont listés explicitement."
  - "Aucune entrée du glossaire n'est laissée vide ou remplacée par une paraphrase."
minChars: 900
# 49000 → 95000 le 2026-08-12 (D-076) — sur mesure du prompt réel, pas sur formule.
#
# 45 368 caractères envoyés sur le livre pilote, soit 7 % de marge. Aucune entrée de T1 ne
# dépend du nombre de chapitres — {{bible}}, {{glossaryFr}}, {{culturalReferences}} sont de
# niveau livre —, la borne n'a donc pas de terme par chapitre. Le doublement couvre leur
# croissance entre un livre de 8 000 mots et un de 50 000 : c'est le glossaire et la bible
# qui enflent, pas la structure. Le garde-fou vise l'injection accidentelle (un manuscrit là
# où l'on attend une bible), pas la croissance normale d'un vrai livre.
maxChars: 95000
---

RÔLE : tu figes la bible de traduction du livre — le glossaire anglais, la voix anglaise et
les adaptations culturelles — AVANT que la moindre page ne soit traduite.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Bible du livre (concepts, fils, personnages récurrents, promesses) :
{{bible}}

Voix de l'auteur en français, telle qu'elle a été écrite :
{{styleGuide}}

Glossaire français figé : chaque concept y porte UN mot, réutilisé partout dans le livre :
{{glossaryFr}}

Références, analogies et exemples repérés comme franco-centrés, à réexaminer un par un :
{{culturalReferences}}

Marché anglophone visé (usages, unités, monnaie, orthographe) :
{{targetMarket}}

RÈGLES

1. Un concept = UN terme anglais, choisi une fois pour toutes. Ce terme sera imposé à toutes
   les pages : ne retiens jamais un synonyme « pour varier », c'est exactement ce que la
   bible existe pour interdire.
2. Deux concepts différents ne peuvent pas recevoir le même terme anglais. Si la langue t'y
   pousse, choisis un terme plus précis pour l'un des deux et dis pourquoi.
3. **CHAQUE TERME EST CHOISI POUR L'OREILLE DU LECTEUR, PAS POUR SA PROXIMITÉ AVEC LE MOT
   SOURCE.** Avant de figer un terme, pose-toi deux questions : quel mot un professionnel de
   ce domaine emploierait-il spontanément sur le marché visé, et que va COMPRENDRE le lecteur
   en le lisant ? Les deux réponses priment sur la fidélité. Trois exemples mesurés sur un
   livre réel : « worksheet » traduit « fiche » mais annonce un exercice scolaire à cases
   vides, que le lecteur cherche et ne trouve pas ; « material » traduit « matière » mais ne
   désigne rien de précis en anglais courant ; « the instruction you type » traduit « la
   consigne » là où le lecteur dit simplement « the prompt » depuis des années. Un terme
   fidèle que le lecteur lit de travers n'est pas de la fidélité, c'est une faute de
   traduction — et comme il est FIGÉ, il se répète à chaque page du livre.
4. La voix de l'auteur ne se traduit pas, elle se réinvente : les tics, le rythme et les
   figures d'une voix française n'ont pas d'équivalent littéral. Rédige un guide de voix
   anglais autonome, utilisable sans lire le guide français.
5. Chaque référence franco-centrée est remplacée par un équivalent anglophone de FORCE
   comparable — même familiarité, même charge émotionnelle, même rôle dans l'argument.
   Un remplacement plus faible que l'original doit être signalé comme tel, jamais maquillé.
   5 bis. **UNE RÈGLE DE DROIT, UN CHIFFRE OU UNE SOURCE NE SE « LOCALISENT » JAMAIS.** La
   règle 5 vaut pour les images, les habitudes et les repères culturels — un GPS, un facteur,
   un voisin de palier. Elle NE VAUT PAS pour ce qui est vérifiable : autorité publique,
   texte de loi, date d'entrée en vigueur, étude chiffrée. Remplacer « la CNIL » par « le
   CAN-SPAM Act et la FTC » n'adapte pas une référence : cela FABRIQUE une affirmation
   juridique que rien ne source, et l'expose à un lecteur qui la croira. Constaté sur le
   livre pilote : l'édition anglaise énonçait une règle de consentement INVERSÉE pour le
   courriel, citait trois dispositifs américains absents de la base de faits, et perdait au
   passage la seule date à conséquence légale du livre (D-106).
   Trois sorties possibles, dans cet ordre :
   a) **garder la source réelle en explicitant son périmètre** — « in France, the CNIL
   requires… » : un lecteur anglophone comprend très bien qu'une règle a un territoire ;
   b) **citer une source du marché visé UNIQUEMENT si elle figure dans la base de faits**,
   avec son intitulé exact ;
   c) **retirer l'affirmation** et renvoyer le lecteur à sa propre juridiction, sans énoncer
   de règle.
   Ce qu'il ne faut jamais faire : nommer un cadre juridique de mémoire. Tu ne sais pas s'il
   dit ce que tu crois, et le juge d'exactitude le vérifiera contre la base de faits, pas
   contre ton souvenir.
6. Ce qui ne se traduit pas se déclare : noms propres, marques, titres d'œuvres,
   concepts-signatures du livre. Un concept-signature qui perd son nom perd le
   bouche-à-oreille qu'il porte.
7. Unités, monnaies, dates et formats de nombres suivent le marché visé. Une conversion
   approximative se dit approximative ; tu n'inventes aucun chiffre.
8. Aucune promesse de résultat, aucun superlatif non étayé n'entre dans le guide de voix.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"glossary":[{"source":"…","target":"…","note":"…"}],"styleGuideEn":"<le guide de voix anglais, autonome>","culturalSwaps":[{"frenchReference":"…","englishReplacement":"…","rationale":"…","strength":"equivalente"}],"doNotTranslate":["…"],"notes":"…"}

`strength` vaut `equivalente`, `affaiblie` ou `renforcee`.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque terme du glossaire source apparaît une fois et une seule dans `glossary`.
- Aucune valeur de `target` n'est employée deux fois.
- `styleGuideEn` se lit seul : il ne renvoie jamais au guide français.
- Chaque élément de `culturalReferences` a été traité : remplacé, ou explicitement conservé.
- `doNotTranslate` contient au moins les concepts-signatures et les noms propres du livre.
- Aucun chiffre absent des sources fournies n'apparaît dans la sortie.
- AUCUN `culturalSwap` ne remplace une autorité, une loi, une date d'entrée en vigueur ou
  une étude par un équivalent du marché visé : ces éléments se gardent avec leur périmètre,
  ou se retirent (règle 5 bis). Un nom de loi que tu cites de mémoire est une invention.
