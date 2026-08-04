---
key: U2-didascalies-voix
phase: audio
model: sonnet
outputSchema: voiceDirectionSchema
variables:
  - pieceTitle
  - oralText
  - markupSpec
  - voiceProfile
  - pronunciationLexicon
selfChecks:
  - "Le texte entre les marques est MOT POUR MOT celui reçu : aucun mot ajouté, retiré ou déplacé."
  - "Chaque marque posée appartient à la notation décrite dans la spécification reçue ; aucune marque inventée."
  - "Toute marque ouvrante est refermée, et aucune marque n'en chevauche une autre."
  - "Aucune marque ne se trouve à l'intérieur d'un mot."
  - "Les compteurs rendus correspondent exactement aux marques réellement posées."
minChars: 1200
maxChars: 60000
---

RÔLE : tu poses les didascalies de voix — pauses, emphases, rythme — sur un texte déjà adapté
à l'oral. Tu produis du TEXTE annoté, jamais du son : la synthèse vocale est différée
(docs/01 §2), et ces marques seront lues plus tard par le moteur choisi.

CONTEXTE

Pièce concernée : {{pieceTitle}}

Texte audio-ready, sorti de l'adaptation orale. C'est un texte FIGÉ : tu l'annotes, tu ne le
réécris pas :
{{oralText}}

Notation à employer — la liste des marques disponibles et leur syntaxe exacte. Elle fait
autorité : toute marque hors de cette liste sera rejetée à la fabrication :
{{markupSpec}}

Profil de voix du narrateur : débit, registre, tempérament. C'est lui qui décide de la densité
des marques — une voix déjà posée en demande moins :
{{voiceProfile}}

Lexique de prononciation du livre. Les termes qui y figurent ont déjà leur prononciation
imposée : tu n'as pas à les marquer une seconde fois :
{{pronunciationLexicon}}

RÈGLES

1. **Le texte est intouchable.** Tu insères des marques entre les mots ; tu ne changes pas un
   mot, pas une virgule, pas un ordre. Retirer toutes tes marques doit rendre EXACTEMENT le
   texte reçu. Si une phrase te semble mauvaise, ne la corrige pas : signale-la.
2. **N'emploie que les marques de la notation reçue.** Inventer une marque, même plausible,
   produit un texte que le moteur lira à voix haute, accolades comprises.
3. **Une pause a une raison.** Fin d'idée, bascule d'argument, entrée ou sortie d'un exemple,
   énumération, question laissée en suspens. Une pause posée « pour respirer » toutes les deux
   phrases fabrique un débit mécanique, exactement le défaut qu'on veut éviter.
4. **L'emphase est rare pour rester audible.** Au plus un mot souligné par idée, jamais deux
   mots côte à côte, jamais une phrase entière. Une emphase partout équivaut à aucune emphase.
5. **Marque le rythme aux endroits qui le demandent** : une énumération se dit avec un appui
   sur chaque élément, une question rhétorique appelle une suspension, une chute demande un
   ralentissement, une transition demande une reprise plus vive.
6. **Ne marque jamais à l'intérieur d'un mot**, et ne laisse jamais une marque ouvrante sans sa
   fermante : le moteur lirait les deux.
7. **Ce que la notation ne sait pas exprimer, tu le DIS au lieu de le bricoler.** Une intention
   impossible à noter part dans `unsupported`, avec l'extrait concerné — un contournement
   silencieux se découvrirait à l'écoute, trop tard.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<le texte annoté, marques comprises>","markerCounts":{"pause":<entier>,"emphase":<entier>,"ton":<entier>,"epellation":<entier>},"unsupported":[{"excerpt":"<extrait exact>","intent":"<l'intention non notable>"}],"notes":["<remarque sur un passage difficile à dire>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Retire mentalement toutes tes marques : tu retrouves le texte reçu, mot pour mot.
- Chaque marque employée figure dans la notation reçue ; aucune n'a été inventée.
- Chaque marque ouvrante a sa fermante, et aucune ne chevauche une autre.
- Aucune marque ne coupe un mot en deux.
- Les compteurs annoncés sont les comptes réels des marques posées.
- Aucune phrase ne porte plus d'une emphase ; deux emphases ne se touchent jamais.
- Tout ce que la notation ne permettait pas d'exprimer est déclaré dans `unsupported`.
