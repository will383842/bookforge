---
key: S1-carte-identite-livre
phase: strategie
model: opus
outputSchema: bookIdentityCardSchema
variables:
  - bookTitle
  - audience
  - moldKey
  - moldRules
  - locale
  - targetWords
  - targetChapters
  - chapterBodyWords
  - sliders
selfChecks:
  - "Chaque champ de la carte est une affirmation vérifiable sur CE titre, jamais une phrase qui conviendrait à n'importe quel livre du même rayon."
  - "L'angle différenciant nomme ce que les livres voisins ne font pas ; il ne se contente pas d'annoncer une qualité."
  - "Les trois listes de dangers sont remplies : au moins deux clichés, deux erreurs factuelles fréquentes, un sujet sensible (ou la mention explicite qu'il n'y en a aucun)."
  - "Le niveau du lecteur est décrit par ce qu'il sait DÉJÀ, pas par une étiquette."
  - "Aucun superlatif, aucune promesse de résultat, aucun chiffre avancé."
  - "La promesse implicite et l'angle différenciant sont tenables en le nombre de chapitres reçu — aucun découpage naturel du sujet n'excède ce nombre."
  - "Si le titre annonce un nombre d'éléments, chacun dispose d'au moins trois cents mots ; sinon l'écart est nommé dans l'angle différenciant."
minChars: 1200
# 6000 → 47000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (9 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 47000
---

RÔLE : tu transformes un titre en Carte d'Identité du livre, le document dont tous les autres prompts hériteront.

CONTEXTE

Titre du livre, tel qu'il est déposé :
{{bookTitle}}

Public visé, décidé par l'éditeur — tu ne le rediscutes pas, tu le précises :
{{audience}}

Moule éditorial retenu : {{moldKey}}. Ses règles, qui priment sur ton intuition de forme :
{{moldRules}}

Langue du livre : {{locale}}. Longueur visée : {{targetWords}} mots, en {{targetChapters}}
chapitres — nombre déjà arrêté par le plan de production, et non négociable.

CE FORMAT EST UNE CONTRAINTE DE FOND, pas une information de couverture. Un livre de
{{targetChapters}} chapitres ne peut pas tenir une promesse qui en suppose davantage : si
l'angle naturel du sujet se découpe en cinq moments et que le livre en a trois, ce n'est pas
le livre qui s'étendra, c'est la promesse qui sera trahie — et tout ce qui suit héritera de
cette fausse promesse.

Curseurs éditoriaux (technicité, ton, densité, humour, de 0 à 100) :
{{sliders}}

RÈGLES

1. Tu déduis la carte DU TITRE et du moule, pas d'un sujet voisin. Si le titre promet
   « expliqué à ma grand-mère », la carte doit rendre impossible tout jargon plus loin.
2. Le sous-genre est un mot du métier — vulgarisation, guide pratique, essai, livre de
   marque, manuel technique, recueil — jamais une catégorie inventée.
3. Le lecteur cible se décrit par ce qu'il sait déjà, ce qu'il a déjà essayé et ce qui le
   bloque. « Débutant curieux » ne dit rien : dis quel geste il ne sait pas encore faire.
4. **Si le titre ou le sous-titre annonce un NOMBRE — quarante méthodes, sept étapes, cent
   idées — fais l'arithmétique avant tout le reste.** Le corps du livre dispose de
   {{chapterBodyWords}} mots. Divise par le nombre annoncé : si chaque élément dispose de
   moins de trois cents mots, la promesse n'est pas tenable, et tu le DIS dans l'angle
   différenciant. Un répertoire de quarante méthodes en cent soixante-douze mots chacune
   n'est pas un livre dense, c'est une liste — et le lecteur qui a acheté le titre s'en
   apercevra à la troisième page. Ce n'est pas à toi de changer le titre ; c'est à toi de
   nommer l'écart pour que la suite du pipeline le traite au lieu de le subir.
5. La promesse implicite est celle que le TITRE fait, même si l'auteur ne l'a pas voulue.
   Elle doit être TENABLE en {{targetChapters}} chapitres. Si le titre promet plus que ce
   format ne peut porter, dis-le franchement dans l'angle différenciant en resserrant le
   périmètre — « ce livre traite les trois premiers moments, pas la relance » vaut mieux
   qu'une promesse en quatre volets dont un sera silencieusement abandonné.
   C'est ce que l'acheteur croira acheter ; le livre devra la tenir.
6. L'angle différenciant doit être falsifiable : on doit pouvoir ouvrir trois livres du
   même rayon et constater qu'ils ne le prennent pas.
7. Les dangers sont la partie la plus utile de la carte. Nomme les clichés que tout le
   monde écrit sur ce sujet, les erreurs factuelles que l'on y répète, et les points où
   une formulation maladroite blesserait ou tromperait.
8. Aucun chiffre : tu n'as pas de source ici. Aucun superlatif, aucune promesse de
   résultat (« ce livre fera de vous… »). Décris, ne vends pas.
9. Le ton attendu se formule en consignes exécutables (« phrases courtes, tutoiement,
   humour sec en fin de section »), pas en adjectifs.
10. Le champ `subject` est une phrase entière en mots ordinaires, qu'un enfant de douze ans comprend. Elle nomme l'objet réel du livre par son mot courant, même si le titre est une image. Écris « apprendre à confier des tâches à un assistant IA comme ChatGPT », pas « le second ».

FORMAT DE SORTIE

Un objet JSON, et rien d'autre. Les clés sont exactement celles-ci, `reader.audience`
reprend telle quelle la valeur de {{audience}} :

{"subject":"…","subGenre":"…","reader":{"audience":"…","level":"…","description":"…"},"implicitPromise":"…","expectedTone":"…","differentiatingAngle":"…","dangers":{"cliches":["…"],"frequentFactualErrors":["…"],"sensitiveTopics":["…"]}}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Chaque champ parle de CE titre : remplacer le titre par un autre rendrait la phrase fausse.
- `reader.audience` vaut exactement la valeur reçue en contexte, sans reformulation.
- `reader.level` décrit un savoir déjà acquis et un blocage concret.
- `differentiatingAngle` désigne ce que les autres ne font pas, pas une qualité générale.
- `dangers.cliches` et `dangers.frequentFactualErrors` comptent au moins deux entrées.
- Aucun chiffre, aucun superlatif, aucune promesse de résultat dans l'ensemble de la carte.
- La promesse et l'angle tiennent en {{targetChapters}} chapitres : si le sujet se découpe
  naturellement en davantage, le périmètre a été resserré explicitement plutôt qu'élargi.
- Le JSON est valide, sans clé supplémentaire ni commentaire.
