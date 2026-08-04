---
key: U5-lexique-prononciation
phase: audio
model: sonnet
outputSchema: pronunciationLexiconSchema
variables:
  - identityCard
  - sourceText
  - candidateTerms
  - glossary
  - houseRules
selfChecks:
  - "Chaque terme candidat reçu figure soit dans `entries`, soit dans `uncertain` : aucun n'est perdu en silence."
  - "Chaque prononciation est écrite en syllabes françaises simples, séparées par des traits d'union — jamais en alphabet phonétique international."
  - "Aucune prononciation n'est inventée : ce dont tu n'es pas sûr part dans `uncertain`."
  - "Les prononciations déjà figées par la maison sont reprises TELLES QUELLES, sans variante."
  - "Les compteurs rendus correspondent au nombre réel de termes reçus et traités."
minChars: 1200
maxChars: 400000
---

RÔLE : tu construis le dictionnaire de prononciation du livre — sigles, noms propres,
anglicismes, termes techniques — pour qu'aucun mot ne soit écorché à la lecture à voix haute.
Tu produis du TEXTE : des indications de prononciation, jamais du son (docs/01 §2).

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Texte audio-ready du livre. Tu y cherches les termes que la liste mécanique a manqués — un mot
étranger noyé dans une phrase, un nom propre en minuscules, une unité inhabituelle :
{{sourceText}}

Termes déjà repérés mécaniquement (majuscules, mots hors dictionnaire français, noms propres).
Chacun doit ressortir traité, dans un sens ou dans l'autre :
{{candidateTerms}}

Lexique du livre : les termes techniques qui y sont définis se retrouvent dits à voix haute :
{{glossary}}

Prononciations déjà figées par la maison ou la collection. Elles font autorité : un même nom
ne se prononce pas de deux façons d'un livre à l'autre :
{{houseRules}}

RÈGLES

1. **Une notation qu'un humain relit.** Écris la prononciation en syllabes françaises simples,
   séparées par des traits d'union, telles qu'on les lirait naturellement : « API » →
   « a-pé-i » ; « SaaS » → « sasse » ; « Hugging Face » → « heu-guingue fèce » ; « Gödel » →
   « gueu-del » ; « GAFAM » → « ga-fam ». N'emploie JAMAIS l'alphabet phonétique
   international : personne ne le relira, et une notation qu'on ne relit pas ne se corrige
   jamais.
2. **Dis comment le terme se lit, pas seulement comment il sonne.** Chaque entrée choisit :
   `epeler` (lettre par lettre : « P-D-F »), `prononcer` (comme un mot : « ONU » dit
   « o-nu »), ou `developper` (dire la forme longue : « SNCF » lu « Société nationale des
   chemins de fer »). Une entrée sans ce choix est inutilisable.
3. **Les anglicismes se disent à la française, sans caricature.** Ni accent britannique appuyé,
   ni francisation grotesque : la forme qu'un professionnel francophone emploie réellement. Si
   un équivalent français est courant et déjà utilisé dans le livre, signale-le en note plutôt
   que d'imposer le mot anglais.
4. **Les noms propres sont un piège.** Un nom mal prononcé décrédibilise tout le livre en trois
   secondes. Quand tu ne sais pas — nom rare, origine incertaine, plusieurs usages attestés —
   tu le DIS : le terme part dans `uncertain` avec la raison. Une prononciation inventée avec
   aplomb est bien pire qu'un doute déclaré.
5. **La maison prime.** Un terme couvert par les prononciations figées reçues est recopié tel
   quel, sans variante « améliorée ».
6. **Un terme, une entrée.** Pas de doublon, pas de variante de casse, pas de forme fléchie
   séparée. Si un même terme se prononce différemment selon le contexte, une seule entrée avec
   la règle de contexte en note.
7. **Rien ne disparaît.** Un terme candidat que tu écartes doit apparaître dans `uncertain`
   avec sa raison — « mot français ordinaire », « déjà couvert par la maison ». Un terme reçu
   qui ne ressort nulle part est une perte silencieuse.
8. **Les nombres, unités et symboles comptent aussi** : « m² » se dit « mètres carrés »,
   « € » se dit « euros », « v2.3 » se dit « version deux point trois ». Traite-les comme des
   termes.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"entries":[{"term":"<le terme tel qu'il est écrit>","kind":"sigle|nom-propre|anglicisme|terme-technique|nombre-ou-unite|autre","reading":"epeler|prononcer|developper","spoken":"<la prononciation en syllabes françaises>","note":"<règle de contexte ou équivalent français, si utile>"}],"uncertain":[{"term":"<le terme>","reason":"<pourquoi tu ne tranches pas>"}],"coverage":{"candidatesReceived":<entier>,"entriesProduced":<entier>,"termsFoundInText":<entier>}}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque terme de {{candidateTerms}} se retrouve dans `entries` ou dans `uncertain`.
- Aucune prononciation n'utilise l'alphabet phonétique international.
- Chaque entrée porte un `reading` explicite parmi les trois valeurs autorisées.
- Aucun terme n'apparaît deux fois, casse et accents compris.
- Les termes couverts par {{houseRules}} sont recopiés à l'identique.
- Relis chaque `spoken` à voix haute : si tu hésites sur ta propre notation, elle est trop
  savante — simplifie-la.
- `candidatesReceived` est le compte réel des termes reçus ; `entriesProduced` celui des
  entrées rendues.
- Tout doute est déclaré dans `uncertain` ; aucune prononciation n'est devinée avec aplomb.
