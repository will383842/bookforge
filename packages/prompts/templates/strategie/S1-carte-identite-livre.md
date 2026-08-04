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
  - sliders
selfChecks:
  - "Chaque champ de la carte est une affirmation vérifiable sur CE titre, jamais une phrase qui conviendrait à n'importe quel livre du même rayon."
  - "L'angle différenciant nomme ce que les livres voisins ne font pas ; il ne se contente pas d'annoncer une qualité."
  - "Les trois listes de dangers sont remplies : au moins deux clichés, deux erreurs factuelles fréquentes, un sujet sensible (ou la mention explicite qu'il n'y en a aucun)."
  - "Le niveau du lecteur est décrit par ce qu'il sait DÉJÀ, pas par une étiquette."
  - "Aucun superlatif, aucune promesse de résultat, aucun chiffre avancé."
minChars: 1200
maxChars: 20000
---

RÔLE : tu transformes un titre en Carte d'Identité du livre, le document dont tous les autres prompts hériteront.

CONTEXTE

Titre du livre, tel qu'il est déposé :
{{bookTitle}}

Public visé, décidé par l'éditeur — tu ne le rediscutes pas, tu le précises :
{{audience}}

Moule éditorial retenu : {{moldKey}}. Ses règles, qui priment sur ton intuition de forme :
{{moldRules}}

Langue du livre : {{locale}}. Longueur visée : {{targetWords}} mots.

Curseurs éditoriaux (technicité, ton, densité, humour, de 0 à 100) :
{{sliders}}

RÈGLES

1. Tu déduis la carte DU TITRE et du moule, pas d'un sujet voisin. Si le titre promet
   « expliqué à ma grand-mère », la carte doit rendre impossible tout jargon plus loin.
2. Le sous-genre est un mot du métier — vulgarisation, guide pratique, essai, livre de
   marque, manuel technique, recueil — jamais une catégorie inventée.
3. Le lecteur cible se décrit par ce qu'il sait déjà, ce qu'il a déjà essayé et ce qui le
   bloque. « Débutant curieux » ne dit rien : dis quel geste il ne sait pas encore faire.
4. La promesse implicite est celle que le TITRE fait, même si l'auteur ne l'a pas voulue.
   C'est ce que l'acheteur croira acheter ; le livre devra la tenir.
5. L'angle différenciant doit être falsifiable : on doit pouvoir ouvrir trois livres du
   même rayon et constater qu'ils ne le prennent pas.
6. Les dangers sont la partie la plus utile de la carte. Nomme les clichés que tout le
   monde écrit sur ce sujet, les erreurs factuelles que l'on y répète, et les points où
   une formulation maladroite blesserait ou tromperait.
7. Aucun chiffre : tu n'as pas de source ici. Aucun superlatif, aucune promesse de
   résultat (« ce livre fera de vous… »). Décris, ne vends pas.
8. Le ton attendu se formule en consignes exécutables (« phrases courtes, tutoiement,
   humour sec en fin de section »), pas en adjectifs.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre. Les clés sont exactement celles-ci, `reader.audience`
reprend telle quelle la valeur de {{audience}} :

{"subject":"…","subGenre":"…","reader":{"audience":"…","level":"…","description":"…"},"implicitPromise":"…","expectedTone":"…","differentiatingAngle":"…","dangers":{"cliches":["…"],"frequentFactualErrors":["…"],"sensitiveTopics":["…"]}}

AUTO-VÉRIFICATIONS — coche chaque point avant de répondre

- Chaque champ parle de CE titre : remplacer le titre par un autre rendrait la phrase fausse.
- `reader.audience` vaut exactement la valeur reçue en contexte, sans reformulation.
- `reader.level` décrit un savoir déjà acquis et un blocage concret.
- `differentiatingAngle` désigne ce que les autres ne font pas, pas une qualité générale.
- `dangers.cliches` et `dangers.frequentFactualErrors` comptent au moins deux entrées.
- Aucun chiffre, aucun superlatif, aucune promesse de résultat dans l'ensemble de la carte.
- Le JSON est valide, sans clé supplémentaire ni commentaire.
