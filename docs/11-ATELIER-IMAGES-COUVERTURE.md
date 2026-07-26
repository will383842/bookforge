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

- Modèle de données : `CoverDesign.layers` = document SVG à couches nommées (fond / voile / titre / sous-titre / auteur / bandeau marque). Rendu via Chromium headless.
- Fonds : 4 directions I6 → génération API images si clé, sinon galerie de fonds SVG génératifs locaux (dégradés, formes, motifs par charte) + import manuel drag & drop.
- Éditeur UI (doc 14) : sélection du fond, édition directe des textes, drag/resize des blocs, choix polices (bibliothèque locale de polices libres premium), couleurs de la charte, **aperçu vignette 80 px temps réel** + aperçu « page de résultats Amazon » (mockup avec 5 vignettes concurrentes factices).
- Exports : JPG 2560×1600 (ebook, < 50 Mo, RGB) ; full-wrap print PDF 300 DPI — dos calculé par `pageCount × épaisseur papier` (table KDP encodée, tests unitaires dédiés) ; carré 3000×3000 (audio V1.1).
- Modifiable à tout moment : la couverture est liée à l'édition ; la re-fabrication ebook après changement de couverture est un run partiel de 2 minutes (doc 15).
