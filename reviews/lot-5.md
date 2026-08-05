# Relecture adversariale — lot 5 « Visuels & couverture » (2026-08-05)

Protocole : docs/17 §5. Deux sous-agents indépendants sur l'état du dépôt après le
commit principal du lot (`7f4f189`).

---

## A. Rapport CONFORMITÉ

Documents relus intégralement : docs/11, docs/17 §4, docs/16 §1, docs/13 §2, docs/10 §1
et §5, docs/06 §2, annexe 99 F.1-F.4 + K.3, D-028. Suites EXÉCUTÉES, pas crues :
99/99 (fabrication + visuels), 34/34 (Livre d'Or, base Docker réelle).

### Confirmé tenu (vérifié, pas supposé)

- **Gate point par point** : 3 visuels = pixels sur disque (`existsSync` + poids > 1 Ko,
  PNG et e-ink, fichier par fichier) ; couverture aux 2 formats (JPG portrait 1600×2560
  exact, PDF à cotes physiques exactes — MediaBox vérifié, une page) ; J11 branché avec
  le scénario complet refus → régénération qui remplace réellement le code → acceptation.
- Chaîne schémas §1.2 complète (thème au rendu, marges/police, 300 DPI en métadonnée,
  e-ink Otsu au seuil unique 4.5:1, mermaid invalide LÈVE) ; chaîne graphiques §1.3
  (factId par POINT au schéma, garde mécanique avant TOUT rendu ET à la régénération).
- Les 7 invariants §4.4 : un test chacun, aux exigences littérales de docs/16 §1
  (couche volontairement débordante, seuil 79/80 des deux côtés, budget recalculé avec
  `wordCount` menteur ignoré, contraste sur le fond réellement RENDU) — et rejoués à
  l'exécution, pas seulement à la frontière I6.
- Table KDP unique, datée, sourcée ; TDD réellement antérieur au code (commit 2f468ab) ;
  `pageCountReference` archivé dans `CoverDesign.layers` — la donnée exacte du rejet
  docs/13 §2 du lot 6 ; écho géométrique comparé au réel à 0,5 mm.
- Les 10 arbitrages de D-028 réellement appliqués, aucun n'est une dérive — sauf le n°6,
  contredit par le code lui-même (→ I2).

### Écarts trouvés → corrigés avant la clôture

- **C1 (critique)** — _L'invariant 7 était branché sur le MAUVAIS champ Z3_ :
  `amazonDescription: z3.backCoverPitch` — le pitch du MÊME panneau, une comparaison
  sans objet ; un hook recopié de la vraie description Amazon (`descriptionHtml`)
  passait un invariant « bloquant à la fabrication ». **Corrigé** : `descriptionHtml`
  débarrassé de ses balises KDP, `insideSummary` conservé.
- **I2 (important)** — _« 3 essais de régénération » : le code n'en faisait que 2_ —
  la constante bornait les JUGEMENTS (3) et non les régénérations, contredisant docs/11
  §1.4, l'annexe F.3 ET D-028 §6. **Corrigé** : 3 régénérations = 4 jugements au
  maximum, constantes renommées pour que la confusion ne revienne pas.
- **I3 (important)** — _Le circuit de repli complet (« jamais de trou dans le livre »)
  n'avait aucun test._ **Couvert** par les gardes du casseur : repli direct après
  4 verdicts, `replier-sur-gabarit` au 1er essai, fichiers du gabarit réellement écrits,
  asset `svg_template` approuvé, trace dans les verdicts.
- **I4 (important)** — _Une illustration planifiée était un trou silencieux garanti_ :
  I4 écrivait son prompt (payé), personne ne le rendait, le `{{fig:…}}` partait muet.
  **Corrigé** : échec IMMÉDIAT et daté (« la chaîne d'illustration IA arrive avec les
  connecteurs du lot 10 ») — un livre ne part pas avec une figure muette. Dette D-029.
- **M2** — seuil J11 en dur : **corrigé**, surcharge par moule consultée comme pour tout
  juge. **M3** — J11 jugeait l'e-ink sans la voir : **corrigé**, la variante niveaux de
  gris est jointe. **M4** — commentaire « percentiles 5/95 » sur une implémentation
  Otsu : **corrigé**. **M6** — `doctor` vérifiait encore `mmdc` retiré par D-028 §1 :
  **corrigé**, retiré de `EXTERNAL_BINARIES`. **M7** — plafond « mention discrète »
  jamais testé de part et d'autre : **couvert** par les gardes du casseur (0/2 exacts,
  cumul inter-chapitres, 4 graphies).

### Écarts DATÉS (D-029) plutôt que corrigés

- **M1** — « A5 crée les `Asset` prévus » : ils ne naissent qu'au rendu.
- **M5** — UNE galerie de fonds génératifs au lieu de plusieurs ; import drag & drop
  au lot 8 avec l'éditeur.
- **M8** — budget K.3 : mécanique présente et testée, branchée dans les checks de
  fabrication au lot 6 (l'endroit exact que docs/11 §1.5 lui assigne).
- **M9** — I1 s'exécute dès A5 : un run mort au Tribunal a payé la charte pour rien.

### Verdict du relecteur

« Gate ATTEINT tel que formulé, et prouvé par exécution […] mais la clôture ne doit pas
précéder la correction de C1 ni des trois importants. » C'est fait : C1, I2, I4 corrigés
en production, I3 couvert, les mineurs corrigés ou datés — dans ce commit de relecture.

---

## B. Rapport CASSEUR

177 tests d'attaque en 11 fichiers `*.casseur.test.ts` (table KDP, couleur, gabarit de
secours, faits, poids, composition, invariants, géométrie, exports, atelier branché,
contexte visuels) — CONSERVÉS comme gardes. 4 cassures réelles, laissées rouges par le
casseur puis corrigées en production (ses tests sont désormais verts).

### Cassures RÉELLES → corrigées

- **B1 — `compressPng` renvoyait un fichier PLUS LOURD que l'original** quand il
  redimensionnait : le `&& !resized` exemptait ce chemin de la promesse écrite trois
  lignes plus haut. Mesuré : rayures de 1 px sur 1601 px → 171 octets à l'origine,
  863 après « compression » (×5). **Corrigé** : l'original gagne dès qu'il est plus
  léger, largeur comprise — la compression sert le budget K.3, des octets, pas des
  pixels.
- **B2 — `frontOnlySvg` dépendait de l'ORDRE des attributs SVG** : sur un document
  équivalent ordonné `width height viewBox`, le remplacement était un no-op SILENCIEUX
  et l'ebook partait avec le full-wrap ENTIER (dos + 4e compris) en couverture.
  **Corrigé** : chaque attribut remplacé séparément dans la balise racine, et LEVÉE si
  aucun `viewBox` racine n'existe.
- **B3 — `compareCoverGeometry` ne comparait jamais `safeArea`** — or c'est contre la
  safeArea ÉCHO-ÉE que le schéma I6 valide le placement des blocs : un écho couvrant
  tout le document faisait accepter des blocs dans le fond perdu, et la fonction censée
  vérifier l'écho répondait « conforme ». **Corrigé** : comparée champ à champ.
- **B4 — ni `spineSafetyMm`** : un dégagement de dos écho-é à zéro (texte jusqu'à la
  pliure) passait sous le radar. **Corrigé** : compté comme les autres cotes.

### Observations consignées (gardes documentaires, pas des défauts)

- Invariant 1 asymétrique amont/aval : I6 exonère tout bloc `image` de la zone
  code-barres, la fabrication n'exonère que le fond — un voile fautif meurt en
  fabrication (échec tardif, jamais silencieux).
- `wrapText` ne coupe pas un mot plus long que sa ligne (limite assumée, gardée).
- Un asset absent du plan A5 est ignoré par J11 sans trace.
- Tolérance géométrique 0,5 mm ≈ 9 pages de papier blanc sur le dos — voulu, à garder
  en tête au lot 6.

### Attaques qui ont TENU (173 gardes vertes)

Dos et frontières KDP recalculés à la main (23/24, 79/80 des deux côtés, zone
code-barres à 0,25″ des coupes du livre FINI, y compris en 5×8) ; Otsu : bimodale
asymétrique 2 %/98 % vue, plancher de masse exact au centième, anticrénelage qui
rendrait min/max complaisant → ratio 1 ; injection XML neutralisée dans le gabarit de
secours ; tangence bord à bord ≠ chevauchement et 0,01 mm de recouvrement = violation ;
budget 150/151 au mot près ; reprise J11 idempotente au jugement près après pause
quota, verdicts d'un autre run ignorés, zéro verdict fantôme sur quota ; scan de marque
sur 4 graphies avec plafonds 0/2 exacts.

### Incident d'hygiène (auto-détecté pendant la relecture)

Le Livre d'Or écrivait ses rendus sous la VRAIE racine de données
(`~/BookForge/assets/<bookId>` — dix dossiers orphelins en une matinée). Corrigé : la
config e2e fixe `BOOKFORGE_HOME` sur `assets/e2e`, effaçable d'un bloc ; les dossiers
orphelins ont été supprimés (artefacts de test du jour, vérifiés avant suppression).

Bilan : 177 attaques, 4 cassures réelles corrigées en production, aucune neutralisée
côté test. Gate vert : 1 250+ tests, Livre d'Or 34/34, 212 s.
