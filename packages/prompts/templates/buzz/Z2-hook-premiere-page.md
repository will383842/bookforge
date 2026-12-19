---
key: Z2-hook-premiere-page
phase: buzz
model: opus
outputSchema: firstPageHookSchema
variables:
  - identityCard
  - positioning
  - styleGuide
  - openingDraft
  - marketStudy
  - forbidden
selfChecks:
  - "La page tient dans un écran de liseuse : le compte de mots du premier écran est donné et respecté."
  - "Une phrase de la page se suffit à elle-même et donnerait envie d'être partagée en capture."
  - "Chaque objection d'acheteur relevée dans l'étude reçoit une réponse située dans la page, ou est déclarée non traitée."
  - "Aucune promesse de résultat, aucun superlatif non étayé, aucun chiffre sans source."
  - "Aucune formule d'annonce du type « dans ces pages, nous allons voir »."
minChars: 900
# 25000 → 51000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 51000
---

RÔLE : tu écris la première page du livre — celle qu'un inconnu lit dans l'aperçu avant
d'acheter — et tu la testes comme une capture d'écran qu'on aurait envie de partager.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Positionnement : promesse en une phrase, ennemi commun, idée contre-intuitive :
{{positioning}}

Voix de l'auteur, à imiter sans jamais la commenter :
{{styleGuide}}

Ouverture actuelle, telle qu'elle a été rédigée. Tu peux la garder, la resserrer ou la
remplacer, mais tu justifies ton choix :
{{openingDraft}}

Étude de marché : ce que les critiques négatives des livres comparables reprochent — ce sont
les objections exactes d'un acheteur hésitant :
{{marketStudy}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Cette page se lit sur un écran, pas sur une feuille. Le premier écran d'une liseuse tient
   environ cent cinquante mots : tout ce qui doit accrocher est là, avant le premier
   défilement.
2. Commence par une scène, une histoire vraie ou une question dérangeante. Jamais par une
   annonce de programme : quelqu'un qui feuillette ne lit pas un sommaire déguisé.
3. Une phrase de cette page doit tenir seule. Sortie de son contexte, sur une capture
   d'écran, elle doit rester compréhensible et donner envie. Désigne-la explicitement.
4. Réponds aux objections réelles, pas aux objections confortables. Prends les reproches des
   critiques négatives des comparables et montre, DANS la page, ce que ce livre fait
   autrement. Une objection que la page ne traite pas se déclare non traitée.
5. Aucun chiffre sans source, aucune promesse de résultat, aucun superlatif non étayé. Cette
   page est du contenu du livre : elle est jugée comme du texte, pas comme une publicité.
6. Respecte la voix de l'auteur : cette page ouvre le livre, elle ne peut pas sonner
   différemment du reste.
7. N'utilise que les balises autorisées du pivot, et seulement si elles servent réellement.
8. Dans les quatre-vingts premiers mots, le sujet du livre est nommé avec un mot courant. Si la page reçue contient cette phrase de repère, conserve son sens.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"content":"<la première page en Markdown pivot>","wordCount":<entier>,"firstScreenWords":<entier>,"shareableLine":"<la phrase qui tient seule, recopiée du texte>","graspedInFiveSeconds":"…","objections":[{"objection":"…","answered":true,"where":"…"}],"rationale":"…"}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `shareableLine` est une sous-chaîne EXACTE de `content`.
- `firstScreenWords` correspond au texte réellement présent avant le premier défilement, et
  ce texte accroche déjà.
- `wordCount` est le compte réel des mots de `content`.
- Chaque objection issue de l'étude figure dans `objections`, traitée ou déclarée non
  traitée — aucune n'est passée sous silence.
- Chaque `where` désigne un passage réel de `content`.
- Aucun chiffre de `content` n'est sans source, aucune promesse de résultat n'y figure.
- La page ne contient aucune annonce de programme.
