# 09 — Structure du livre : le gabarit complet imposé

Structure contractuelle de tout livre non-fiction produit (le moule fiction a sa variante §4). Elle est encodée dans `MoldConfig.structure` et le plan de run la déroule — c'est la réponse exacte à l'exigence : « image, sommaire, résumé, préambule, introduction, corps et chapitres, conclusion, à retenir par chapitre, lexique, essentiels du livre ».

## 1. Ordre canonique (ebook FR ; miroir EN identique)

| # | Élément | Produit par | Notes |
|---|---|---|---|
| 1 | Couverture | Studio couverture (doc 11) | image + typo composée. En print, la couverture est un **full-wrap** : panneau arrière (4e), dos, face avant — doc 11 §4 |
| 2 | Page de titre | fabrication | titre, sous-titre, persona |
| 3 | Copyright / mentions | fabrication | éditeur, ISBN, année, mention IA choisie, dépôt légal (print) |
| 4 | **Sommaire** | fabrication (généré, jamais écrit) | ancré, s'adapte au nombre réel de chapitres |
| 5 | **Résumé du livre** | Z3 dérivé | 150-250 mots, donne envie SANS déflorer. C'est une **page intérieure** — à ne pas confondre avec la 4e de couverture physique (doc 11 §4), qui est un dérivé Z3 **plus court** (≤ 150 mots) et différemment composé |
| 6 | **Préambule** | prompt dédié **E0** (catalogue → **57 prompts** avec E9) | 1-2 pages : pourquoi ce livre existe, à qui il s'adresse, comment le lire — voix de l'auteur |
| 7 | **Introduction** | E5 (écrite en DERNIER) | la page la plus lue sur Amazon : traitée comme page de vente |
| 8..n | **Chapitres** | E2/E3 + visuels | chaque chapitre se termine par un encadré **« À retenir »** (3-5 points, balise `{{aretenir}}`, style visuel dédié) + le pas d'action concret |
| n+1 | **Conclusion** | E6 | récapitulation émotionnelle + premier pas + ouverture |
| n+2 | **L'essentiel du livre** | prompt dédié **E9** (généré depuis les « À retenir » + bible) | 2-4 pages : LA synthèse relisible en 10 min — argument de vente et de relecture |
| n+3 | **Lexique** | généré depuis `GlossaryEntry` | chaque terme avec sa définition simple validée J1/J2 ; ebook : entrées liées depuis le texte |
| n+4 | Ressources / pour aller plus loin | issu de la FactBase (sources publiques citées) | optionnel par moule |
| n+5 | Bio de l'auteur | Z7 | règles N.14 (rien d'inventé vérifiable) |
| n+6 | Page marque (si brand) | corpus R6 | Axion-IA + lien |
| n+7 | Demande d'avis | gabarit fixe | formulation conforme aux règles Amazon |

Adaptation à la longueur (doc 06 §3) : sous 8 000 mots, préambule et « Essentiel » se compactent (fusion possible préambule/introduction signalée par l'architecte) ; le lexique n'apparaît qu'à partir de 6 termes.

## 2. Balises du Markdown pivot (ADR-6) — liste fermée

`{{fig:<figKey>}}` visuel · `{{encadre:<type>}}…{{/encadre}}` (types : exemple, attention, action, citation) · `{{aretenir}}…{{/aretenir}}` · `{{lexique:terme}}` marque un terme du glossaire · `{{action}}…{{/action}}` pas concret de fin de chapitre. Le parseur (`packages/shared/pivot.ts`) est STRICT : balise inconnue = erreur de validation, jamais de passage silencieux. Chaque balise a son rendu défini en EPUB (CSS) et en PDF print (doc 13).

## 3. Invariants vérifiés mécaniquement (avant Tribunal — validateur de structure)

- Chaque chapitre a exactement un `{{aretenir}}` (3-5 puces) et ≥ 1 `{{action}}` (moules pratiques).
- Tout terme `{{lexique:…}}` existe dans `GlossaryEntry` (et réciproquement : terme du glossaire jamais marqué → avertissement).
- Tout `{{fig:…}}` correspond à un `Asset` approuvé avant fabrication.
- Sommaire, numérotation, ordre : générés, donc toujours justes par construction.

## 4. Variante fiction

Remplace 5-8 et n+1/n+2 par : accroche/4e de couverture (spécifique genre — composition doc 11 §4.3), prologue optionnel, scènes/chapitres SANS « À retenir » ni lexique (sauf glossaire d'univers si SF — option du moule), note d'auteur finale, teaser du tome suivant si série. Le reste (couverture, copyright, bio, avis) est identique.
