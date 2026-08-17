# Composition de la couverture « Le Second »

Trois scripts, dans cet ordre. Ils sont **déterministes** : mêmes entrées, même sortie.

```
node _cover/composer.mjs    # compose le texte sur le fond, produit wrap-final.png
node _cover/verifier.mjs    # mesure les marges et la zone code-barres
node _cover/livrer.mjs      # produit le PDF d'impression et la couverture ebook
```

## Ce qui vit ici, et ce qui n'y vit pas

Ce dossier garde ce qui **régénère** la couverture : les scripts et les polices. Il ne garde
aucune sortie — elles pèsent 35 Mo et existent déjà ailleurs :

- `assets/<bookId>/couverture/` — pour la chaîne de fabrication
- `Bureau/KDP-Le-Second/` — pour le téléversement KDP

## Ce dont les scripts ont besoin

Le **fond** : `couverture-full-wrap-3759x2775.png`, fourni par Will, dans `~/Downloads`.
Il porte l'illustration, l'aplat de 4e, la photo d'auteur et la zone code-barres réservée
en blanc. Il ne porte **aucun texte** : tout le texte est composé par `composer.mjs`, en
vectoriel, puis rasterisé à 300 ppi. C'est ce qui rend la couverture rejouable.

Les **polices** (`fonts/`) sont sous licence OFL : Playfair Display pour les titres,
Cormorant Garamond pour le sous-titre et les textes de 4e.

## Géométrie — À RECALCULER SI LE NOMBRE DE PAGES CHANGE

Les constantes de `composer.mjs` valent pour **6 × 9 pouces, 124 pages, papier blanc** :

| | |
|---|---|
| full-wrap | 3759 × 2775 px à 300 ppi |
| dos | 0,2792 in = 7,09 mm = 84 px |
| frontière dos / 1re | x = 1921 px |
| zone code-barres | x 1163→1762, y 2303→2662 — **laissée vierge** |
| marge de sécurité | 112 px du bord du fichier |

Le dos dépend du nombre de pages : `spineWidthIn(pages, "white")` dans
`packages/fabrication/src/kdp-specs.ts`. Si la pagination bouge, recalculer `X_DOS` et
`X_AVANT`, et **demander un fond régénéré à la nouvelle largeur de dos**.

## ⚠️ Une refabrication écrase la couverture

`rebuild-exports` recompose la couverture par la chaîne et remplace les fichiers de
`assets/<bookId>/couverture/`. Après toute refabrication, relancer `composer.mjs` puis
`livrer.mjs`, et recopier.

## Contrôles passés le 2026-08-17

| | mesuré | exigé |
|---|---|---|
| marge gauche | 130 px | ≥ 112 |
| marge droite | 181 px | ≥ 112 |
| marge haute | 130 px | ≥ 112 |
| marge basse | 125 px | ≥ 112 |
| pixels dans la zone code-barres | **0** | 0 |

`verifier.mjs` les rejoue : il compare le rendu final au fond d'origine, pixel à pixel, et
ne relève que ce qui a été **ajouté** par la composition.
