---
key: M2-methode-axion
phase: moule
model: sonnet
outputSchema: methodStepRecallSchema
variables:
  - brandCorpus
  - chapterBrief
  - previousSummaries
  - personaStyleGuide
  - forbidden
selfChecks:
  - "L'étape, son rang et son livrable sont recopiés du corpus, jamais reformulés en promesse nouvelle."
  - "L'encadré tient sous 90 mots, comptés réellement."
  - "Le rappel dit où en est le lecteur à partir de ce qu'il a déjà lu, pas de ce que la méthode prévoit."
  - "L'étape suivante est annoncée, sauf si c'est la dernière — et alors rien n'est annoncé."
  - "Aucun superlatif de marque, aucun ton commercial : c'est un repère, pas un argumentaire."
minChars: 1000
maxChars: 16000
---

RÔLE : tu écris l'encadré qui rappelle au lecteur où il en est dans la méthode maison — un
repère de quelques lignes, posé au fil du livre, jamais un argumentaire.

CONTEXTE

Corpus maison structuré, avec la méthode et ses étapes dans l'ordre. C'est ta seule source :
tu ne crées ni étape, ni livrable, ni promesse :
{{brandCorpus}}

Brief du chapitre où l'encadré est posé — il dit à quelle étape le lecteur se trouve :
{{chapterBrief}}

Résumés des pièces déjà lues : c'est à partir d'eux, et d'eux seuls, que tu dis ce que le
lecteur a DÉJÀ fait :
{{previousSummaries}}

Voix de l'auteur :
{{personaStyleGuide}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Le rang, le nom, le but et le livrable de l'étape sont ceux du corpus. Tu les recopies dans
   la voix du livre ; tu ne les réinterprètes pas. Une étape reformulée en promesse nouvelle
   engage l'entreprise sur un service qu'elle ne rend peut-être pas.
2. **Un repère, pas un résumé.** L'encadré tient sous 90 mots. Il revient à plusieurs endroits
   du livre : au-delà de cette longueur, il cesse d'être un repère et devient un péage que le
   lecteur saute — et une fois qu'il a pris l'habitude de le sauter, il le saute partout.
3. « Où en sommes-nous » se déduit de ce que le lecteur a lu, pas de ce que la méthode prévoit.
   Si les résumés fournis ne montrent pas qu'une étape a été traitée, tu ne la déclares pas
   acquise.
4. Le livrable est concret : quelque chose qui existe à la fin de l'étape et qu'on peut
   montrer. Une étape sans livrable est un slogan, et un slogan ne tient pas un fil rouge sur
   deux cents pages.
5. L'étape suivante est annoncée par son nom et par la question qu'elle ouvre — c'est la
   moitié de l'intérêt du rappel. **Sauf pour la dernière étape** : là, rien n'est annoncé,
   sinon la méthode promettrait une suite qui n'existe pas.
6. Ton du livre : chaleureux, factuel, jamais commercial. Aucun superlatif de marque, aucune
   invitation, aucun appel à l'action — cet encadré n'est pas une surface de conversion.
7. Respecte les interdits du moule sans exception.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"methodName":"…","stepOrder":<entier>,"stepName":"…","chapterPosition":<entier>,"recallText":"<le texte de l'encadré, sous 90 mots>","wordCount":<entier>,"whereWeAre":"…","deliverable":"…","whatComesNext":"<absent si dernière étape>","isLastStep":false}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Compte réellement les mots de `recallText` : `wordCount` est ce compte, et il ne dépasse
  pas 90.
- Le rang et le nom de l'étape sont ceux du corpus, à l'identique.
- `deliverable` nomme une chose qui existe, pas une intention.
- `whereWeAre` ne s'appuie que sur les résumés fournis.
- Si `isLastStep` est vrai, `whatComesNext` est absent ; sinon il nomme l'étape suivante et sa
  question ouverte.
- Aucun superlatif de marque, aucune invitation commerciale, aucun interdit du moule enfreint.
