# 11 — Atelier images et studio couverture (implémentation)

## 1. Chaîne des visuels internes (100 % locale, zéro coût)

1. A5 (plan des visuels) crée les `Asset` prévus avec leur `figKey` et leur message unique.
2. **Schémas** : I2 → code Mermaid → `mmdc` → SVG → post-traitement (palette de la charte du livre `identityCard.artDirection`, police, marges) → PNG 300 DPI via sharp + variante e-ink (niveaux de gris, contraste vérifié ≥ 4.5:1).
3. **Graphiques** : I3 → spec Chart.js JSON (validée zod) → rendu Chromium headless (Playwright) 2x → PNG. Les données viennent EXCLUSIVEMENT de `Fact` (id de faits référencés dans la spec — vérifié mécaniquement).
4. **Contrôle J11** (multimodal via passerelle) : chaque image est notée (lisibilité 3 s, conformité charte, e-ink) → 3 essais de régénération avec correctifs → sinon fallback : schéma SVG simplifié depuis un gabarit maîtrisé (jamais de trou dans le livre).
5. Poids : budget < 5 Mo par EPUB (annexe 99 K.3) — compression et redimensionnement automatiques, rapport de poids dans les checks de fabrication.

## 2. Illustrations IA (optionnelles, ADR-3)

Seulement si clé OpenAI configurée ET moule le prévoyant. Prompt I4 depuis la charte ; interdiction de texte dans l'image (consigne + détection OCR au contrôle J11 : texte détecté → rejet automatique).

## 3. Studio couverture

- Modèle de données : `CoverDesign.layers` = document SVG à couches nommées, **chaque couche portant son panneau** (`front` | `spine` | `back`). Face avant : fond / voile / titre / sous-titre / auteur / bandeau marque. Dos et panneau arrière : §4. Rendu via Chromium headless.
- Fonds : 4 directions I6 → génération API images si clé, sinon galerie de fonds SVG génératifs locaux (dégradés, formes, motifs par charte) + import manuel drag & drop. Le fond du full-wrap est **continu sur les trois panneaux** (il traverse le dos) : une image de fond conçue pour la seule face avant est étirée ou recadrée, jamais dupliquée.
- Éditeur UI (doc 14) : sélection du fond, édition directe des textes, drag/resize des blocs, choix polices (bibliothèque locale de polices libres premium), couleurs de la charte, **aperçu vignette 80 px temps réel** + aperçu « page de résultats Amazon » (mockup avec 5 vignettes concurrentes factices) + **aperçu full-wrap déplié** avec zones de sécurité et emplacement du code-barres matérialisés (§4).
- Exports : JPG 2560×1600 (ebook, < 50 Mo, RGB) ; full-wrap print PDF 300 DPI — dos calculé par `pageCount × épaisseur papier` (table KDP encodée, tests unitaires dédiés) ; carré 3000×3000 (audio V1.1).
- Modifiable à tout moment : la couverture est liée à l'édition ; la re-fabrication ebook après changement de couverture est un run partiel de 2 minutes (doc 15).

## 4. Quatrième de couverture et full-wrap print

Le contenu de la 4e existe déjà (Z3, Z7, Z5) ; ce qui suit définit **la surface qui le porte**. Sans cette section, l'export full-wrap ne composerait que la face avant et le code-barres KDP s'imprimerait par-dessus le texte.

### 4.1 Géométrie du full-wrap (les trois panneaux)

`largeur = 2 × largeur_page + dos + 2 × fond_perdu`, `hauteur = hauteur_page + 2 × fond_perdu`. Ordre de gauche à droite : **panneau arrière, dos, face avant**.

Les valeurs numériques (fond perdu, marge de sécurité, épaisseur papier par type, gabarit du code-barres, seuil de pages autorisant le texte de dos) vivent dans **une table KDP unique et versionnée** (`packages/fabrication/kdp-specs.ts`), jamais en dur dans le code de rendu. Elles sont **revérifiées contre la documentation KDP en vigueur au moment du lot 5** et la date de vérification est inscrite dans la table — même règle d'honnêteté que l'annexe 99 applique à Virtual Voice. Repères de départ à confirmer : fond perdu 0,125 pouce sur les quatre bords extérieurs, marge de sécurité du texte 0,25 pouce depuis la coupe, gabarit code-barres 2 × 1,2 pouce, texte de dos interdit sous 79 pages.

### 4.2 Couches du panneau arrière (non-fiction)

Sept blocs, ordonnés du haut vers le bas, chacun une couche nommée et optionnelle sauf mention :

| Couche | Contenu | Source | Règle |
|---|---|---|---|
| `back.category` | catégorie / rayon | Z4 (1re des 3 catégories) | une ligne, petites capitales |
| `back.hook` | **accroche** | Z3 dérivé | **obligatoire** — une phrase, corps ≈ 2× le texte courant |
| `back.bullets` | 3-5 bénéfices | Z3 dérivé | verbes d'action ; jamais des fonctionnalités |
| `back.pitch` | pour qui / pourquoi maintenant | Z3 dérivé | 40-60 mots |
| `back.proof` | citation du livre ou avis | Z5 (meilleure phrase-choc) | entre guillemets, attribuée |
| `back.bio` | bio auteur courte | Z7 | 2-3 lignes ; règles N.14 (rien d'inventé vérifiable) |
| `back.footer` | logo éditeur, ISBN, prix | fabrication | **au-dessus** de la zone code-barres |
| `back.barcode-safe` | zone réservée | — | **obligatoire, toujours vide** (§4.4) |

**Budget de texte : 150 mots maximum** sur le panneau arrière une fois la zone code-barres retirée. C'est une contrainte physique, pas éditoriale : le résumé intérieur de doc 09 §1 ligne 5 fait 150-250 mots et **ne peut pas** être recopié tel quel. Le dérivé 4e est plus court et plus vendeur.

### 4.3 Variante fiction

Remplace `bullets` + `pitch` par : `back.pitch` = pitch de 100-150 mots au présent posant héros, enjeu et obstacle, **s'arrêtant avant la résolution** (aucun dénouement — vérifié par J13), et `back.comparables` = « pour les lecteurs de… » (issu de l'étude de marché S3). `hook`, `proof`, `bio`, `footer` et la zone code-barres sont identiques.

### 4.4 Invariants vérifiés mécaniquement (bloquants à la fabrication)

1. **Zone code-barres vide** : aucune couche visible n'intersecte le gabarit du code-barres, positionné en bas à droite du panneau arrière. Violation = échec de fabrication, jamais un avertissement.
2. **Marge de sécurité** : aucun texte à moins de la marge de sécurité d'un bord de coupe ou d'une pliure de dos.
3. **Texte de dos** : présent si et seulement si `pageCount` atteint le seuil KDP ; centré, à distance minimale des deux pliures.
4. **Accroche présente** : `back.hook` non vide — un panneau arrière muet ne part pas en fabrication.
5. **Budget de mots** : total du texte du panneau arrière ≤ 150 mots.
6. **Contraste** : ratio texte/fond ≥ 4.5:1 sur chaque bloc, mesuré sur le fond réellement rendu sous le bloc (pas sur la couleur nominale de la charte).
7. **Non-duplication** : `back.hook` n'est pas identique mot pour mot à la description Amazon Z3 ni au résumé intérieur — contextes de lecture différents.

Chacun de ces sept invariants a son test unitaire (doc 16 §1), au même titre que le calcul du dos.

### 4.5 Contrôle J11 et checkpoint

Le full-wrap déplié passe le contrôle multimodal J11 comme les visuels internes (lisibilité, conformité charte), avec un critère supplémentaire : **la 4e se lit-elle en 15 secondes**, hiérarchie à trois niveaux visible. Le rendu déplié figure au checkpoint final (doc 14) parmi les « couverture en situation ».
