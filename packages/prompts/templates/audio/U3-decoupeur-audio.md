---
key: U3-decoupeur-audio
phase: audio
model: sonnet
outputSchema: audioTrackPlanSchema
variables:
  - identityCard
  - tableOfContents
  - authorName
  - imprint
  - channelRules
  - wordsPerMinute
selfChecks:
  - "Chaque pièce du sommaire apparaît dans exactement une piste ; aucune n'est oubliée, aucune n'est comptée deux fois."
  - "Les durées sont calculées avec le débit reçu, jamais estimées au jugé."
  - "La somme des durées de pistes égale la durée totale annoncée."
  - "Aucune coupure ne tombe au milieu d'une idée : une piste commence et finit sur une frontière du livre."
  - "L'annonce de narration numérique reprend MOT POUR MOT la formulation imposée par le canal quand il en impose une."
minChars: 1200
# 30000 → 38000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 38000
---

RÔLE : tu établis le plan de pistes du livre audio et tu écris les textes d'accompagnement —
ouverture, clôture, crédits, annonce de narration numérique. Tu produis du TEXTE et un
découpage, jamais du son : la synthèse et le montage sont différés (docs/01 §2).

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Structure du livre : chaque pièce dans l'ordre, avec son titre et son nombre de mots. C'est ta
seule source pour le découpage — n'invente aucune pièce :
{{tableOfContents}}

Nom de l'auteur, tel qu'il doit être prononcé : {{authorName}}

Marque éditrice, à créditer : {{imprint}}

Règles du canal de distribution : durées admises, mentions obligatoires, contraintes de
titrage. Elles priment sur ton intuition :
{{channelRules}}

Débit de lecture retenu, en mots par minute : {{wordsPerMinute}}. Toute durée que tu annonces
se calcule avec ce nombre, jamais autrement.

RÈGLES

1. **Le découpage épouse le livre, il ne le redécoupe pas.** Une piste commence et finit sur
   une frontière réelle : début de pièce, fin de pièce, ou grande section interne clairement
   identifiée dans le sommaire. Couper au milieu d'un raisonnement laisse l'auditeur en plan.
2. **Toutes les pièces sont placées, chacune une seule fois.** Un plan qui perd la conclusion
   ou dédouble un chapitre produit un livre audio incomplet, et personne ne s'en aperçoit avant
   la mise en ligne.
3. **Une piste très longue se scinde, une piste très courte se regroupe** — dans les limites du
   canal. Quand aucune limite n'est imposée, vise des pistes de durée comparable : un auditeur
   choisit ses pistes à la durée affichée.
4. **Les durées sont un calcul, pas une opinion** : nombre de mots divisé par le débit reçu.
   Arrondis à la minute la plus proche, jamais en dessous de une minute.
5. **Les titres de pistes se lisent à l'écran d'un téléphone** : numéro, puis titre court et
   parlant. Pas de sous-titre à rallonge, pas de ponctuation décorative.
6. **L'ouverture est dite, pas lue.** Elle annonce le titre, l'auteur, ce que l'auditeur va
   apprendre, et elle dure moins de quarante-cinq secondes. La clôture remercie, rappelle le
   titre et propose la suite. Ni l'une ni l'autre ne promet un résultat.
7. **Tu n'inventes aucune formule juridique.** Si le canal impose une formulation d'annonce de
   narration numérique, tu la reprends mot pour mot. S'il n'en impose aucune, tu écris une
   phrase simple et honnête qui dit que la narration est produite par une voix de synthèse.
   Tu ne cites aucune loi, aucun article, aucun numéro de référence.
8. Les crédits nomment l'auteur, la marque éditrice et l'année ; ils ne remercient personne qui
   ne figure pas dans le contexte reçu.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"tracks":[{"position":<entier à partir de 1>,"title":"<titre de piste>","pieces":["<titre de pièce du sommaire>"],"words":<entier>,"estimatedMinutes":<nombre>}],"openingScript":"<texte d'ouverture>","closingScript":"<texte de clôture>","creditsScript":"<crédits>","narrationDisclosure":"<annonce de narration numérique>","disclosureVerbatim":<true si la formulation vient telle quelle du canal, false si tu l'as rédigée>,"totalEstimatedMinutes":<nombre>,"notes":["<point à trancher par un humain>"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- Compare ta liste de pièces à celle du sommaire : même ensemble, sans manque ni doublon.
- Les positions de pistes se suivent, à partir de 1, sans trou.
- Pour chaque piste : durée = mots ÷ {{wordsPerMinute}}, arrondie, jamais nulle.
- La somme des durées des pistes est bien la durée totale annoncée.
- Aucune piste ne viole une durée imposée par le canal.
- L'ouverture tient sous quarante-cinq secondes au débit reçu.
- `disclosureVerbatim` dit la vérité : true seulement si la formulation figurait dans les
  règles du canal.
