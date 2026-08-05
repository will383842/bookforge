# Relecture adversariale — lot 6 « Fabrication » (2026-08-05)

Protocole : docs/17 §5. Deux sous-agents indépendants sur l'état du dépôt après le
commit principal du lot (`b026518`).

---

## A. Rapport CONFORMITÉ

Documents relus intégralement : docs/13, docs/17 §4, docs/16 §1, annexe 99 K.1-K.6 +
E.4 + N.13/N.15/N.17, docs/09 §3/§6, docs/11 §4, docs/07 §4 bis, D-028/D-029. Suites
EXÉCUTÉES : Livre d'Or 40/40 (41 s), fabrication 99/99 avec le vrai epubcheck.

### Confirmé tenu (vérifié en exécutant, pas supposé)

- **epubcheck RÉEL zéro erreur sur le Livre d'Or** (jar 5.1.0, JRE portable), verdict
  archivé sur `Export.epubcheckOk`, LEVÉE si le jar manque — pas de mode dégradé sur le
  gate. **Golden structurel** comparé au zip réel, `mimetype` vérifié à l'octet.
- **Calculs KDP en TDD**, table datée et sourcée, repère « ~2,75 $ » de K.3 honnêtement
  déclaré périmé. Poids K.3 strict + recompression automatique.
- **L'ordre imposé docs/13 §2** : pageCount RÉEL sorti de Paged.js, full-wrap re-validé
  contre lui, rejet motivé. **Discipline recto MESURÉE** sur les pages produites.
- PLAGIAT honnêtement NON EXÉCUTÉ ; statuts de mots-clés RECOPIÉS jamais promus ;
  ASIN/URL VIDES au paquet web ; jaquettes redimensionnées jamais régénérées ;
  accessibilité N.17 déclarée ET tenue.

### Écarts trouvés → corrigés avant la clôture

- **C1 (critique)** — _Aucun QR nulle part_, et le chemin marque jamais exercé.
  **Traité honnêtement** : check de fabrication dédié — « aucune » ⇒ absence exigée et
  tenue (vert) ; niveau marque ⇒ ROUGE BLOQUANT nommant la chaîne manquante (D-030) —
  un livre de marque ne part pas sans ses QR, et personne ne peut le croire parti.
- **C2 (critique)** — _Le livre fabriqué n'avait pas ses liminaires_ (« un livre sans
  page de copyright ne part pas en fabrication », docs/09). **Corrigé** : l'assemblage
  de fabrication compose copyright (éditeur SAS AXION-IA, mention IA N.13), message aux
  lecteurs (sans invitation ni QR au niveau « aucune »), avertissement, résumé (Z3),
  bio (Z7) et demande d'avis — depuis la matière déjà jugée, sans inventer un mot. Le
  « à trancher au lot 6 » du lot 3 est tranché. L'EPUB du Livre d'Or passe de 15 à 27
  entrées, golden refigé.
- **C3 (critique)** — _Rendu de contrôle absent et non déclaré._ **Traité** : entrée de
  checksLog explicite « NON EXÉCUTÉ — arrive avec l'écran de checkpoint du lot 8 »
  (D-030), non bloquante et VISIBLE — plus jamais une absence muette.
- **C4 (critique)** — _Post-traitement print absent SANS aveu._ **Corrigé/traité** :
  fontes embarquées et minimum 24 pages vérifiés EN PRODUCTION (checksLog), Ghostscript
  déclaré NON EXÉCUTÉ avec son périmètre exact (D-030, binaires lot 10), et la
  référence D-030 du code existe désormais.
- **I1** — _test de déterminisme flaky (98/99 sous charge)._ **Corrigé** : les images
  d'entrée sont figées — le golden compare le CONSTRUCTEUR, pas l'encodeur sharp sous
  concurrence.
- **I3** — _« balises consommées » vert par construction._ **Corrigé** : le rapport
  collecte les résidus `{{…}}` de chaque corps rendu et le check peut rougir.
- **I4** — pages ≥ 24 en production : **corrigé** (voir C4).
- **I6/I7** — paquet web : full-wrap copié, changelog lu de l'ÉDITION (plus d'en-dur
  faux dès la 2e édition), catégories + mots-clés avec statut + campaignCode dans
  metadonnees.json ; éditeur UNE source (`SAS AXION-IA`, N.13). Plan de lancement Z6
  rendu LISIBLE (7 jours, e-mail et posts prêts à coller, analyse Select K.3) au lieu
  d'un JSON brut.
- **I8** — D-030 écrit, PROGRESS lot 6 écrit (ce commit).

### Écarts DATÉS (D-030) plutôt que corrigés

- **I2** — contrat typographique §2 bis : seule la discipline recto est MESURÉE ; grille
  de ligne de base, veuves/orphelines, intertitres orphelins, empagement, césures max 2,
  en-têtes relus sur le PDF restent déclarés en CSS. Mesures mécaniques au lot 10.
- **I5 partiel** — captures du rendu (lot 8), contenu A+ avec images aux gabarits (lot
  8/10), dépôt légal BnF et mentions audio dans la checklist (lot 9/V1.1).
- **M1-M5** — 150 DPI approximé par largeur utile (documenté), série/ISBN non passés,
  charte non injectée dans le thème, golden PDF/kit par listes d'attendus.

### Verdict du relecteur

« Gate aux deux tiers tenu […] gate NON tenu à la lettre tant que I1 n'est pas
corrigé ; les quatre critiques sont absentes du code ET de DECISIONS.md — la
combinaison que le protocole interdit. » Les quatre critiques sont corrigées ou
honnêtement avouées ci-dessus, I1 est stabilisé, D-030/PROGRESS existent — et le gate
a été rejoué VERT après corrections (297 s).

---

## B. Rapport CASSEUR

81 tests d'attaque en 6 fichiers `*.casseur.test.ts` (argent, convertisseur, zip,
validations, print, worker) — CONSERVÉS comme gardes. 12 défauts réels, tous corrigés
en production ; les sentinelles sont retournées et figent le comportement durci.

### Cassures RÉELLES → corrigées

- **B1 — Redevance 70 % NÉGATIVE rendue sans erreur** (2,99 $ + 60 Mo → −4,21 $ imprimé
  dans le kit). **Corrigé** : levée avec le conseil « plan 35 % » ; la grille DIT
  « plan70 impossible » au lieu d'un chiffre négatif.
- **B2 — Arrondi des demi-centimes au hasard du flottant** (0,35×6,30 → 2,20 mais
  0,35×4,30 → 1,51). **Corrigé** : recollage décimal avant l'arrondi — le demi-centime
  monte, toujours.
- **B3 — Le « minimum viable » print était SOUS le point mort** (3,83 $ annoncé ET
  accepté quand le plancher réel est 3,84 — l'arrondi passait avant la garde, et
  « −0 < 0 » est faux). **Corrigé** : garde sur la valeur BRUTE, minimum au PLAFOND du
  centime.
- **B4 — Le jeton U+2063 non défendu** : un texte d'auteur contenant `⁣LEX0⁣` devenait
  un lien fantôme et le texte original disparaissait. **Corrigé** : le séparateur
  invisible est retiré du texte d'auteur — sans perte typographique.
- **B5 — `[voir]({{lexique:x}})` fuyait en URL percent-encodée morte.** **Corrigé** : la
  forme encodée du jeton est remplacée par l'URL réelle du lexique.
- **B6 — Deux pièces à la même position : perte de contenu SILENCIEUSE** (JSZip écrasait
  le fichier homonyme). **Corrigé** : refus à la frontière, position fautive nommée.
- **B7 — « Café »/« cafe » : deux `<dt>` au même id, EPUB invalide prouvé par epubcheck
  en bout de chaîne.** **Corrigé** : refus immédiat à la frontière, les deux graphies
  nommées.
- **B8 — Un livre `language: en` truffé de français en dur** (Sommaire, Lexique,
  À retenir). **Corrigé** : tables de libellés FR/EN dans le convertisseur ET le
  builder, tri du glossaire par la langue du livre.
- **B9 — Faux positif bloquant du check de liens** (« numerique » jugé mort quand
  l'ancre de « numérique » le résout). **Corrigé** : le check utilise LA MÊME
  normalisation que les liens réels (`lexiqueAnchor`).
- **B10 — Gouttière figée sur l'ESTIMATION** : un livre qui change de palier de pages
  partait relié avec la mauvaise marge. **Corrigé** : `pageCountOverride` + deuxième
  passe du worker quand le palier mesuré diffère — même logique que le dos.
- **B11 — Un `null` dans Z4/Z5 faisait exploser tout le kit** en TypeError brute.
  **Corrigé** : les lignes illisibles s'écartent, le livrable survit.
- **B12 — Accroche I6 absente = section vide en silence** au paquet web. **Corrigé** :
  « — » visible, comme les champs voisins.

### Suites de la re-validation réelle

L'entrée des liminaires (C2) a fait passer l'intérieur de 31 à 46 pages : le rejet du
full-wrap s'est déclenché EXACTEMENT comme docs/13 §2 l'exige. L'estimation de pages a
été RECALIBRÉE sur la pagination mesurée (300 mots/page + 2 pages par ouverture de
pièce + 4 fixes — le Livre d'Or estime 48 pour 46 réelles, dans la tolérance du dos),
et la fixture I6 recomposée sur la géométrie recalculée.

### Attaques qui ont TENU (69 gardes vertes)

Bornes 70 % au centime près (2,98/2,99/9,99/10,00), équilibre exact 70=35 → 35,
frontières 23/24/109/110/828/829, zone code-barres confinée même en 5×8 ;
déterminisme byte-à-byte à entrées égales, mimetype STORE première entrée, métadonnées
XML-hostiles → epubcheck zéro erreur ; injection `</text>` neutralisée ; jar absent →
message actionnable ; 5 Mo pile → ROUGE ; ±8/±9 du dos exacts dans les deux sens ;
reprise J11 idempotente ; statut de mot-clé jamais promu ; Z4 sans `retained` → « — »
sans crash ; grille au poids RÉEL de l'export vérifiée à la main.

Bilan : 81 attaques, 12 cassures réelles corrigées en production, aucune neutralisée
côté test. Gate vert rejoué après corrections : 297 s.
