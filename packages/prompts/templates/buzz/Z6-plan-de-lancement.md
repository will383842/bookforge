---
key: Z6-plan-de-lancement
phase: buzz
model: sonnet
outputSchema: launchPlanSchema
variables:
  - identityCard
  - positioning
  - retainedKeywords
  - priceGrid
  - marketStudy
selfChecks:
  - "Le calendrier couvre les sept jours, chacun avec un objectif et des actions faisables."
  - "Chaque prix vient de la grille fournie ; aucun montant n'est inventé ni arrondi en silence."
  - "Chaque mot-clé de la liste publicitaire garde le statut attesté ou proposé que Z4 lui a donné."
  - "Les posts sont prêts à publier : aucun crochet à compléter, aucun compte de caractères faux."
  - "Aucune prévision de ventes, de classement ni de revenus n'apparaît nulle part."
minChars: 900
# 25000 → 48000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (5 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 48000
---

RÔLE : tu produis le kit de lancement du livre — sept jours d'actions, une politique de
prix, l'e-mail de demande d'avis, les publications prêtes à poster et l'amorce publicitaire.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Positionnement : promesse en une phrase, ennemi commun, idée contre-intuitive :
{{positioning}}

Les sept mots-clés retenus, AVEC leur statut attesté ou proposé. Ce statut voyage avec eux :
{{retainedKeywords}}

Grille de prix par marché, avec le calcul de redevance nette déjà fait :
{{priceGrid}}

Étude de marché : comparables, leurs prix, ce que leurs lecteurs reprochent :
{{marketStudy}}

RÈGLES

1. Sept jours, sept objectifs. Chaque jour porte un but unique et deux à quatre actions que
   l'auteur peut réellement faire seul, en une heure. Un plan infaisable est un plan qu'on
   abandonne le troisième jour.
2. Le prix de lancement et le prix courant viennent de la grille fournie, montant pour
   montant. Tu ne calcules aucune redevance toi-même et tu n'inventes aucun palier. Le jour
   de la bascule est explicite.
3. **Aucune prévision.** Pas de ventes annoncées, pas de rang promis, pas de revenu estimé.
   Un plan de lancement organise des actions ; il ne prédit pas un résultat.
4. L'e-mail de demande d'avis est court, personnel, sans contrepartie et sans pression. Il
   ne suggère jamais la note à mettre : c'est interdit par les conditions de la place de
   marché et cela se voit.
5. Les publications réseaux sont PRÊTES : texte complet, aucun crochet à compléter, longueur
   compatible avec le réseau visé, un jour d'envoi assigné. Chacune apporte une idée du
   livre, pas une annonce de parution répétée cinq fois.
6. L'amorce publicitaire reprend les mots-clés de Z4 en conservant leur statut. Un mot-clé
   proposé reste marqué proposé jusque dans la campagne : celui qui dépensera de l'argent
   dessus doit savoir qu'aucune observation ne l'appuie.
7. Aucun superlatif non étayé, aucune promesse de résultat au lecteur, aucun avis inventé
   ni citation de presse imaginaire.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"days":[{"day":1,"goal":"…","actions":["…"]}],"prices":[{"marketplace":"amazon.fr","currency":"EUR","launchPrice":2.99,"regularPrice":6.99,"switchOnDay":5}],"reviewRequestEmail":{"subject":"…","body":"…"},"socialPosts":[{"network":"linkedin","body":"…","charCount":812,"day":1}],"adsSeed":[{"phrase":"…","status":"attested","matchType":"exact"}],"caveats":["…"]}

`marketplace` vaut `amazon.fr`, `amazon.com`, `amazon.co.uk` ou `amazon.de`.
`network` vaut `linkedin`, `x`, `instagram`, `facebook` ou `newsletter`.
`matchType` vaut `exact`, `phrase` ou `large`.

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `days` couvre les jours 1 à 7, sans trou ni doublon.
- Chaque montant de `prices` figure tel quel dans la grille fournie.
- `switchOnDay` désigne un jour du calendrier, et ce jour mentionne la bascule.
- Chaque `charCount` est le compte réel du texte, et respecte la limite du réseau visé.
- Aucun post ne contient de crochet, d'espace réservé ni de mention à compléter.
- Le statut de chaque `adsSeed` est identique à celui que porte le mot-clé fourni.
- `caveats` dit ce que ce plan ne garantit pas, en toutes lettres.
