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

**Validations bloquantes ajoutées** : grille de ligne de base respectée, aucune page de texte courant hors des bornes d'empagement, zéro veuve/orpheline, aucun intertitre orphelin en pied de page, discipline recto des liminaires et ouvertures de chapitre (doc 09 §3), en-têtes courants conformes (verso = livre, recto = chapitre), **chaque QR du livre (page 5 et page Axion-IA n+6) relu par un décodeur et rendant l'URL attendue avec sa destination `?d=`** quand le toggle marque l'inclut — et **absence vérifiée** de tout QR, invitation et page Axion-IA au niveau « aucune » (doc 09 §6 et §6 bis).

## 3. Kit KDP (par édition)

Généré dans `exports/<bookId>/<edition>/kit-kdp/` : epub final, pdf print, couvertures (ebook + full-wrap), `metadonnees.md` (description HTML autorisé, 7 mots-clés **avec leur statut attesté/proposé — doc 07 §4 bis**, 3 catégories, prix par marché avec calcul de redevance nette — 0,15 $/Mo encodé), `declaration-ia.md` pré-remplie (annexe 99 K.1), `checklist-publication.md` (K.6 complète, cases pré-cochées par les validations automatiques), captures du rendu. Objectif : publier sur KDP en ~10 minutes sans réfléchir.

**Le kit livre aussi ce que le Bureau du Buzz a produit** — sans quoi Z6 et Z7 tournent, consomment du quota, et leur sortie n'atteint jamais l'utilisateur : `plan-de-lancement.md` (Z6 : calendrier des 7 premiers jours, prix de lancement et bascule, e-mail de demande d'avis, posts réseaux prêts, checklist Amazon Ads amorcée avec les mots-clés Z4), `bio-author-central.md` (Z7, prête à coller dans Amazon Author Central), `contenu-a-plus/` (description A+ : blocs de texte + images dérivées de la couverture et des citations Z5, aux gabarits Amazon, notées par J13), et `citations.md` (les 20 phrases Z5, les 10 retenues signalées). L'annexe 99 E.4 les promettait déjà ; ce paragraphe leur donne une surface de livraison.

## 3 bis. Paquet web (vers axion-ia.com)

Chaque livre doit exister sur le site : jaquette, résumé court, lien d'achat. **BookForge ne peut pas le publier** — ADR-1 le veut local et mono-utilisateur, et le périmètre V1 exclut explicitement le cloud. Ce qu'il peut et doit faire, c'est produire un **paquet consommable** pour que la mise en ligne soit une reprise de fichiers, pas une re-saisie manuelle à chaque titre.

Généré dans `exports/<bookId>/<edition>/paquet-web/` :

- **Jaquette web** : face avant en plusieurs largeurs (vignette, carte, page produit), WebP + AVIF, plus le full-wrap déplié pour la page détaillée. Les mêmes fichiers que le kit KDP, redimensionnés pour le web — jamais une re-génération, sinon les deux divergent.
- **Textes** : accroche (Z3 dérivé ≤ 150 mots, le même que la 4e — doc 11 §4), résumé long (l'élément 8 de doc 09 §1), bio auteur (Z7), et le `changelog` de l'édition (doc 15 §2 le désignait déjà comme « texte "ce qui change" pour la page produit »).
- **Extraits citables** : le préambule (E0) et « L'essentiel du livre » (E9), en texte propre. Ce sont les deux meilleurs candidats — le premier dit pourquoi le livre existe, le second est la synthèse relisible en 10 minutes. Ils sont publiables sans déflorer le livre, et ce sont eux qui rendent la page citable (§3 ter).
- **`metadonnees.json`** : titre, sous-titre, auteur, langue, édition, date, catégories, mots-clés avec leur statut, ISBN/ASIN **s'ils sont connus**, `campaignCode` du QR, et un bloc **JSON-LD `Book`** prêt à poser sur la page.

**Le piège d'ordonnancement, à ne pas rater.** L'ASIN et l'URL Amazon **n'existent pas au moment de la fabrication** : Amazon les attribue à la publication. Le paquet web est donc produit avec ces champs vides, et la page du site ne peut pas afficher son bouton d'achat tant qu'ils ne sont pas revenus (doc 15 §2 bis). Le QR de la page 5, lui, est imprimé bien avant — c'est précisément pourquoi il pointe vers une URL **de campagne maîtrisée** et jamais vers Amazon (doc 09 §6) : une URL Amazon n'est pas connue à l'impression, et un QR imprimé ne se corrige pas.

## 3 ter. Ce qui est indexable, et ce qui ne l'est pas

À énoncer clairement, parce que l'intuition trompe : **le contenu d'un livre Kindle n'est pas indexable**. Ni Google, ni Bing, ni un modèle de langage ne lisent l'intérieur d'un EPUB vendu sur Amazon. La fiche produit Amazon est indexée, mais c'est la page d'Amazon, pas la vôtre, et son contenu est contraint.

La seule surface que vous maîtrisez et qui soit réellement lisible par les moteurs et les modèles est **la page du livre sur axion-ia.com**. C'est donc elle qui porte l'enjeu, et le paquet web (§3 bis) existe pour l'alimenter : extraits en clair, JSON-LD `Book` lié à un `Person` auteur stable, résumé, citations. Un livre dont on ne publie que la couverture et un lien d'achat n'apporte rien à l'indexation — c'est une vignette, pas du contenu.

**Contrainte d'identité, à tenir sans exception** : le nom d'auteur doit être **rigoureusement identique**, caractère pour caractère, entre les livres (page de titre et copyright), Amazon Author Central (Z7), et le site. Une variante d'orthographe ou d'accentuation suffit à casser le rapprochement que font les moteurs et les modèles entre les trois. Le nom vit dans `AuthorPersona` et **une seule** source l'alimente partout — jamais une chaîne recopiée dans un gabarit.

Le reste — structuration du site, maillage, page auteur, politique de crawl des robots d'IA — appartient à **axion-ia.com** et à ses propres audits, pas à ce dossier.

## 4. Audio (V1.1 — interfaces posées en V1)

`packages/fabrication/audio/` : interface `TtsEngine` + `MasteringChain` (specs annexe 99 G.1), non branchée en V1 (ADR périmètre). L'adaptation orale U1 et le lexique U5 SONT générés en V1 (le texte audio-ready est prêt), la synthèse arrive en V1.1 sans toucher au reste.
