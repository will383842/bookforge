---
key: Z3-description-amazon
phase: buzz
model: opus
outputSchema: amazonDescriptionSchema
variables:
  - identityCard
  - positioning
  - marketStudy
  - bookEssentials
  - styleGuide
  - forbidden
selfChecks:
  - "La description n'emploie que les balises HTML acceptées par la fiche produit."
  - "Le pitch de quatrième de couverture fait 150 mots au maximum, compte réel à l'appui."
  - "Le résumé intérieur fait entre 150 et 250 mots et ne dévoile pas la fin du raisonnement."
  - "Aucun superlatif non étayé, aucune promesse de résultat, aucun avis inventé."
  - "Chaque chiffre avancé vient des sources fournies et porte sa source."
minChars: 900
# 26000 → 58000 le 2026-08-11 — recalibrage en LOT sur mesures réelles (D-057) :
# somme des entrées déclarées (6 variables) + 12 000 de contexte fixe
# + 8 000 de marge. Le garde-fou vise l'injection accidentelle (un manuscrit là où
# l'on attend un chapitre), pas la croissance normale de la matière d'un vrai livre.
maxChars: 58000
---

RÔLE : tu écris les trois textes de présentation du livre — la description de la fiche
produit, le pitch de quatrième de couverture et le résumé intérieur — en copywriting, pas
en résumé scolaire.

CONTEXTE

Carte d'Identité du livre :
{{identityCard}}

Positionnement : promesse en une phrase, ennemi commun, idée contre-intuitive :
{{positioning}}

Étude de marché : comparables, leurs promesses, ce que leurs critiques négatives réclament :
{{marketStudy}}

L'essentiel du livre — ce qu'il apporte réellement, section par section :
{{bookEssentials}}

Voix de l'auteur : ces textes entrent dans le livre, ils doivent sonner comme lui :
{{styleGuide}}

Interdits du moule, non négociables :
{{forbidden}}

RÈGLES

1. Trois textes, trois usages, trois longueurs. Ils ne se recopient pas l'un l'autre :
   - la **description de fiche produit**, structurée attention / intérêt / désir / action ;
   - le **pitch de quatrième de couverture**, 150 mots MAXIMUM parce que le panneau arrière
     est une surface physique une fois la zone du code-barres retirée ;
   - le **résumé intérieur**, page du livre, 150 à 250 mots, qui donne envie sans déflorer.
2. Le résumé intérieur et le pitch de quatrième NE SONT PAS le même texte, et le second
   n'est pas une troncature du premier : plus court, plus vendeur, autrement composé.
3. La description n'accepte qu'un HTML pauvre : sauts de ligne, paragraphes, gras,
   italique, souligné, intertitres de niveau 4 à 6, listes ordonnées ou non. Toute autre
   balise est rejetée par la fiche produit ; n'en emploie aucune.
4. **Ces textes entrent dans le livre.** Ils sont jugés comme du contenu : pas de superlatif
   non étayé, pas de promesse de résultat, pas de « best-seller » auto-décerné, pas d'avis
   ni de recommandation inventés, aucun chiffre de vente.
5. Pars d'une situation que le lecteur reconnaît, puis nomme clairement le sujet du livre dans les deux premières phrases, avec les mots que les lecteurs emploient. Ni peur ni urgence. Aucun conseil pour tromper quelqu'un, ni peur ni urgence fabriquée ; le lecteur a une bonne raison de ne pas avoir encore agi, reconnais-la.
   Une description qui commence par « Ce livre traite de » a déjà perdu.
6. Réponds aux reproches faits aux comparables : c'est le seul argument de différence dont
   tu disposes qui ne soit pas une opinion.
7. L'appel à l'action reste sobre et honnête : ce que le lecteur saura faire, pas ce qu'il
   deviendra.

FORMAT DE SORTIE

Un objet JSON, et rien d'autre :

{"descriptionHtml":"<la description, HTML pauvre uniquement>","aida":{"attention":"…","interest":"…","desire":"…","action":"…"},"backCoverPitch":"…","backCoverWordCount":<entier>,"insideSummary":"…","insideSummaryWordCount":<entier>,"htmlTagsUsed":["p","b"]}

AUTO-VÉRIFICATIONS — coche mentalement chaque point avant de répondre

- `htmlTagsUsed` liste EXACTEMENT les balises présentes dans `descriptionHtml`, et toutes
  appartiennent à la liste autorisée.
- `backCoverWordCount` est le compte réel de `backCoverPitch` et vaut 150 au maximum.
- `insideSummaryWordCount` est le compte réel de `insideSummary` et tombe entre 150 et 250.
- Le pitch de quatrième n'est pas une coupe du résumé intérieur : les deux se lisent
  différemment.
- Aucun des trois textes ne contient de superlatif non étayé ni de promesse de résultat.
- Chaque chiffre avancé provient des sources fournies.
