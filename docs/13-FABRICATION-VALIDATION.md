# 13 — Fabrication et validation (`packages/fabrication`)

## 1. EPUB 3 (format Kindle unique — annexe 99 K.4)

1. Assemblage par **générateur EPUB maison** (décision ferme — pas de pandoc, pour garder le contrôle total des balises maison) : conversion du Markdown pivot en XHTML sémantique (chaque balise a son rendu : `{{aretenir}}` → `<aside class="aretenir">`, etc.), 1 fichier XHTML par chapitre, OPF/nav/TOC générés, sommaire ancré, zip EPUB conforme (mimetype non compressé en première entrée). La validation epubcheck systématique est le filet de sécurité de ce choix.
2. CSS maison `packages/fabrication/themes/` : thème par défaut soigné (typographie, encadrés, images pleine largeur, mode sombre liseuse OK) ; thème par moule (fiches pour livres-artefacts). Pas de CSS par livre — la charte joue sur variables (couleurs/accents).
3. Métadonnées OPF complètes (titre, sous-titre, auteur=persona, langue, description, série, éditeur, date, ISBN si print lié) + **métadonnées d'accessibilité EPUB** (schema.org accessibility — N.17) : structure navigable, alts partout, contrastes.
4. **Validations bloquantes** (résultats dans `Export.checksLog`) : epubcheck **zéro erreur** (warnings listés) ; poids < 5 Mo (sinon recompression automatique puis re-check) ; liens/ancres internes valides ; toutes images présentes et approuvées ; balises pivot toutes consommées ; rendu de contrôle : ouverture headless (moteur EPUB JS) + captures de 6 pages types (archivées, montrées au checkpoint).
5. Kindle Previewer : ne tourne pas sous Linux/serveur — intégré à votre checkpoint : l'app affiche le chemin de l'EPUB + checklist Previewer en 5 points (N.8). Case à cocher au checkpoint final.

## 2. PDF print (broché 6×9", N&B)

- HTML print dédié + CSS paged media rendu par Chromium headless : marges miroir, gouttière selon pageCount (table KDP), veuves/orphelines contrôlées, folios, en-têtes de chapitre, images 300 DPI N&B (variantes e-ink réutilisées).
- **Ordre imposé** : le PDF intérieur est produit AVANT le full-wrap, car le `pageCount` final conditionne à la fois le dos et l'autorisation du texte de dos (doc 11 §4). Un full-wrap fabriqué à partir d'un `pageCount` périmé est un défaut d'impression garanti : la fabrication rejette un `CoverDesign` dont le `pageCount` de référence diffère de celui du PDF intérieur qui vient d'être produit.
- Post-traitement Ghostscript : fontes embarquées, conversion niveaux de gris de l'intérieur, aplatissement. Validations : nombre de pages ≥ 24 (minimum KDP), zones de sécurité, fontes toutes embarquées (vérifié via pdffonts), **les sept invariants du panneau arrière (doc 11 §4.4)**, full-wrap aplati en un seul PDF sans traits de coupe. Pas d'exigence PDF/X (KDP ne l'exige pas ; Chromium ne le produit pas — décision assumée). Grands caractères : même chaîne, feuille de style dédiée (corps 16-18 pt) — option de l'édition.

## 2 bis. Contrat typographique (ce qui rend une page « composée » plutôt qu'« imprimée »)

W6 assure déjà la micro-typographie française (espaces insécables, guillemets « », tirets cadratins, nombres, capitales). Ce qui suit est la **macro-typographie** : sans elle, « mise en page de grande qualité » n'est pas une exigence vérifiable. Toutes les valeurs vivent dans le thème (`packages/fabrication/themes/`), aucune en dur dans le générateur.

- **Grille de ligne de base** : un interlignage unique gouverne toute la page ; chaque bloc (titre, encadré, image, légende) occupe un multiple entier de cette valeur. C'est ce qui fait que deux pages en vis-à-vis « tombent » ensemble. Contrôlé mécaniquement sur le PDF : la position verticale de chaque ligne de texte courant est un multiple de la ligne de base, à la tolérance du moteur près.
- **Échelle typographique** : une seule progression géométrique pour tous les corps (texte, intertitres, titres, légendes, folios). Aucun corps arbitraire.
- **Empagement** : bloc de texte de 60-70 signes par ligne — au-delà l'œil perd la ligne suivante, en deçà le rythme se hache. Marges intérieures augmentées selon `pageCount` (la gouttière mange de la marge sur un dos épais), marges extérieures et de pied plus généreuses que la tête.
- **Césure française activée** (dictionnaire FR), maximum 2 césures consécutives, jamais de césure sur la dernière ligne d'un paragraphe ni avant un changement de page.
- **Veuves et orphelines interdites** (déjà §2), plus : pas de ligne creuse de moins de 4 signes, pas d'intertitre en bas de page sans au moins 2 lignes de texte sous lui.
- **Un seul niveau de renfoncement** : premier paragraphe après un titre ou un blanc sans alinéa, les suivants avec — convention constante, jamais mélangée avec un espacement inter-paragraphes.
- **Encadrés et visuels** ancrés au plus près de leur appel, jamais rejetés à plus d'une page ; légende solidaire de son visuel.

**Validations bloquantes ajoutées** : grille de ligne de base respectée, aucune page de texte courant hors des bornes d'empagement, zéro veuve/orpheline, aucun intertitre orphelin en pied de page, discipline recto des liminaires et ouvertures de chapitre (doc 09 §3), en-têtes courants conformes (verso = livre, recto = chapitre), **QR de la page 5 relu par un décodeur et rendant l'URL attendue** (doc 09 §6).

## 3. Kit KDP (par édition)

Généré dans `exports/<bookId>/<edition>/kit-kdp/` : epub final, pdf print, couvertures (ebook + full-wrap), `metadonnees.md` (description HTML autorisé, 7 mots-clés, 3 catégories, prix par marché avec calcul de redevance nette — 0,15 $/Mo encodé), `declaration-ia.md` pré-remplie (annexe 99 K.1), `checklist-publication.md` (K.6 complète, cases pré-cochées par les validations automatiques), captures du rendu. Objectif : publier sur KDP en ~10 minutes sans réfléchir.

## 4. Audio (V1.1 — interfaces posées en V1)

`packages/fabrication/audio/` : interface `TtsEngine` + `MasteringChain` (specs annexe 99 G.1), non branchée en V1 (ADR périmètre). L'adaptation orale U1 et le lexique U5 SONT générés en V1 (le texte audio-ready est prêt), la synthèse arrive en V1.1 sans toucher au reste.
