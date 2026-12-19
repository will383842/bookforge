# Journal de session — 2026-08-17

Ce fichier est écrit AU FIL DE L'EAU pour que rien ne se perde si la session se ferme.
Il est sur disque, dans le dépôt, à côté du code qu'il décrit.

---

## 1. Identité d'auteur — TERMINÉ (non commité)

**Antoine Fabre → Williams J. → Williams Jullin.** Le nom vivait à trois endroits :
`AuthorPersona.penName`, `AuthorPersona.bio`, et la sortie de l'étape `Z7-page-auteur`
(qui alimente la page « À propos de l'auteur » ET le nom posé sur la couverture, car
`visuals.ts:857` relit Z7 avant le persona). Les trois sont à jour.

**Bio réécrite** à partir de la seule fiche publique `axion-ia.com/fr/equipe/williams`,
volet IA uniquement. Écarté volontairement, avec la raison consignée dans `omitted` :

- **Qualiopi** — le dépôt du site porte `QUALIOPI_CERTIFICATION_OBTENUE = false`. Une
  première rédaction l'affirmait (résumé de la page en ligne). Retiré avant fabrication.
  Une allégation de certification d'État dans un livre imprimé ne se corrige pas.
- « Top 1 % des experts IA », « agence conseil IA N°1 en France » — slogans de page
  d'accueil, sans classement ni méthodologie référencés.
- « Dix ans en transformation digitale » — auto-déclaré, sans source, hors périmètre IA.

**Mention retenue** : « fondateur et CEO d'Axion-IA.com » (avec le `.com`, demandé par Will).

Décisions écrites : `DECISIONS.md` **D-157**.

## 2. Entité JSON-LD unifiée — TERMINÉ (non commité)

Le dépôt fabriquait QUATRE `@id` pour la même personne. Tout converge désormais sur
`https://axion-ia.com/fr/equipe/williams#person`.

- **BookForge** : `AuthorPersona.pageUrl` + `sameAs` (migration
  `20260817110000_page_d_autorite_de_l_auteur`), lus par `web-package.ts`. `pageUrl` à
  `null` conserve l'ancien comportement dérivé.
- **axionia** : `FOUNDER_PERSON_ID` + `founderUrl()` + `FOUNDER.pagePath/pageLocale` dans
  `lib/brand.ts`. Corrigés : `buildPersonJsonLd` (défaut `slug = "will"`, ancre morte),
  `buildArticleJsonLd` (aucun `@id` → un `Person` anonyme par article, sur tout le volume
  éditorial du site), `buildPersonWilliamsJsonLd` (la locale fabriquait un second `@id`),
  et quatre `reviewedBy`.

Décisions écrites : **D-158**. Tests : 5 neufs dans `jsonld-validation.spec.ts`.

## 3. Route /livres du site — TERMINÉ (non commité)

`/fr/livres` + `/fr/livres/[slug]`, construite AVANT publication et volontairement
**hors index** : `noindex, follow`, absente du sitemap, aucun bouton d'achat, et le
JSON-LD `Book` n'émet ni `offers`, ni `datePublished`, ni `isbn`, ni ASIN.

**Le seul geste à la publication** : remplir `publication` dans `src/content/livres.ts`
(`asin`, `amazonUrl`, `printIsbn`, `datePublished`). L'URL Amazon est le déclencheur.
11 tests couvrent les deux états.

## 4. Figures du livre — TERMINÉ (non commité)

Trois bugs distincts, tous corrigés à la racine :

1. **La police n'existait pas.** La charte demande IBM Plex Sans ; aucune n'est installée,
   le dépôt n'embarquait que Literata (un sérif). Chromium retombait sur son défaut →
   vingt schémas en Times. Police désormais EMBARQUÉE en base64 dans chaque SVG
   (`packages/visuals/src/typo-schema.ts`, `packages/visuals/fonts/`, licence OFL).
2. **7 gabarits de secours sur 20.** Le gabarit empilait `[titre, message tronqué à 60
signes, « Voir le texte ci-contre »]` — chantier n°1 de D-092, nommé le 9 août, jamais
   câblé. Réécrit : pas de titre, retour à la ligne, jamais de troncature, pastilles
   numérotées, hauteur auto. Et il reprend les VRAIS libellés du dernier code mermaid,
   récupéré dans la trace `LlmCall` (ADR-7). **20/20 sont maintenant de vrais schémas.**
3. **Résolution 110–236 ppi** au lieu de 300. Deux causes : le facteur d'échelle était fixe
   (3) et multipliait la largeur intrinsèque du SVG, pas la largeur imprimée ; et mermaid
   pose `max-width: 275px` sur sa racine, donc le navigateur composait à 275 px même pour
   un schéma de 530. Échelle calculée depuis la cible (4,95 in × 300 ppi), plafond levé,
   résultat MESURÉ puis repris une fois s'il manque. **1515–1905 px, soit 306–385 ppi.**

Tests : 307 dans `packages/visuals`.

## 5. Manuscrit — 6 corrections posées (en base)

Script à ancres exactes, refusant d'écrire si une chaîne ne se retrouve pas — il a
d'ailleurs refusé au premier essai, sur des espaces insécables (`251 000 €`).

- 2 × `{{lexique:mandat}}` parasites (chap. pos 5) — le mot s'ajoutait au montant et au
  verbe « stipulait ».
- 1 ancre ouvrant une phrase, imprimée en minuscule (pos 9).
- 2 apostrophes droites dans `{{lexique:dossier d'entrées}}` (pos 5 et 7) — courbes ailleurs.
- **La contradiction de la conclusion** (pos 11) : les chapitres 3 et 8 placent le tri des
  candidatures hors mandat définitivement, la conclusion le rouvrait.

Sur les 46 ancres du livre : **44 correctes, 2 fautives.**

## 6. Pagination — EN COURS, correctif INCOMPLET ⚠️

**Cause racine trouvée et prouvée** : `hyphens: auto` (`print.css`). Mécanisme complet —
Chromium césure le dernier mot d'une page ; Paged.js tronque le paragraphe AU POINT DE
CÉSURE, donc en plein mot ; Chromium recompose le reste, qui occupe une ligne de plus ;
Paged.js ne remesure jamais (`checkOverflowAfterResize` compare à `NaN`, la garde est
morte) ; la ligne coule dans une colonne hors feuille que `overflow: hidden` masque. Le
texte reste dans le DOM — invisible à tous les contrôles — et n'est pas dans le PDF.

**Posé** : un huitième contrôle GÉOMÉTRIQUE dans `pdf.ts` (« ce qui est composé tient-il
dans la colonne imprimée ? »). C'est le seul qui puisse voir cette perte.

**⚠️ RÉGRESSION NON RÉSOLUE.** `hyphens: manual` casse
`print.integration.test.ts` → « l'entrée jadis pathologique pagine COMPLÈTE (D-092) » :
sur un paragraphe de plus de mille mots, Paged.js reboucle, déclare « Layout repeated at »
et ABANDONNE tout le reste du document. Vérifié par `git stash` : le test passe sur HEAD,
donc c'est bien mon correctif qui le casse.

Essayés SANS succès : `overflow-wrap: break-word` (le cas n'est pas un mot long, mais un
paragraphe long) ; retrait de `text-wrap: pretty`.

**À faire** : trouver un réglage qui ferme la perte de texte SANS provoquer l'abandon.
Ne pas livrer en l'état — l'abandon est un défaut plus grave que celui qu'on corrige.

## 7. Ce qui reste, et qui ATTEND WILL

- **Couverture** : le fichier fourni est à 119 ppi (300 exigés) et son ratio est faux de
  4,6 %. Inutilisable pour l'impression. Il faut soit l'illustration seule en
  `1875 × 2775`, soit le full-wrap en `3757 × 2775`. Dos = 0,2725 in (6,9 mm) à 121 pages.
  **Sous-titre à corriger sur l'image** : elle porte « L'employé qui ne dort jamais », le
  livre porte « L'employé IA qui ne dort jamais » (décision de Will : garder « IA »).
- **Section D** : ISBN, dépôt légal, imprimeur — données que seul Will détient.
- **QR** : à retirer. Deux voies — niveau de marque « aucune » (retire aussi les deux pages
  qui les portent, le livre perd 2 pages) ou modification du code de composition.
  ⚠️ Les QR pointent aujourd'hui vers `/r/<code>`, route qui **n'existe pas** sur le site
  (il sert `/qr/<slug>`). Bloquant pour l'impression : un QR imprimé est irrévocable.

## 8. Reste à traiter (audit rendu, non appliqué)

- Contradictions figure/texte B2, B3, B6 — l'audit a trouvé que **deux étaient attribuées
  au mauvais schéma** dans l'analyse de Will. À vérifier avant d'appliquer.
- E2 (continuité ch. 4 → ch. 5), E3 (critères du ch. 5 vs « L'essentiel »).
- E4 : répétitions (12 constats, plus lourdes qu'annoncé).
- F1–F5 : annexe modèle de mandat, page de notes/sources, page blanche avant la conclusion,
  positionnement Axion-IA p. 22.

## 9. État git — RIEN N'EST COMMITÉ, RIEN N'EST DÉPLOYÉ

- **BookForge** : 19 fichiers modifiés/nouveaux, branche `main`, 0 commit d'avance.
- **axionia** : 15 fichiers, ⚠️ **branche HEAD DÉTACHÉE** — créer une branche AVANT tout
  commit, sinon les commits ne sont référencés par rien.
- Le livre n'a PAS été refabriqué depuis les correctifs : le PDF de `exports/…/1.3/` porte
  encore tous les défauts.
- Le run est en pause sur `CHECKPOINT-FINAL`, édition 1.3 en `building`.

---

## 10. Couverture — CE QUI EST PROUVÉ (2026-08-17, fin de session)

**La maquette fournie ne peut PAS servir de full-wrap.** Mesuré, pas supposé :

|            | Maquette   | KDP exige (6×9, 121 p.) |
| ---------- | ---------- | ----------------------- |
| 4e         | 43,7 %     | 48,9 %                  |
| **dos**    | **5,23 %** | **2,18 %**              |
| 1re        | 51,1 %     | 48,9 %                  |
| résolution | 119 ppi    | 300 ppi                 |
| ratio      | 1,4156     | 1,3538                  |

**Le dos est 2,40 × trop large.** Deux impasses :

- garder l'image telle quelle → les pliures de l'imprimeur ne tombent pas sur le dos ;
  elles mordent dans l'illustration d'un côté, dans le cadre de la 4e de l'autre ;
- comprimer aux bonnes proportions → le texte du dos est écrasé à 42 % de sa largeur.

**La FACE AVANT, elle, tombe juste** : ratio 0,691 contre 0,662 attendu, 2 % d'écart,
absorbés par un recadrage centré. Elle est donc utilisable.

### Le sous-titre : RÉSOLU

« L'employé qui ne dort jamais » → « L'employé **IA** qui ne dort jamais ». Le texte
d'origine est pixellisé : impossible d'insérer « IA » localement, toute la ligne se décale.
Cinq essais, dans l'ordre :

1. prélèvement d'une bande fine étirée → traînées verticales visibles ;
2. bandeau semi-opaque (85 %) → l'ancien texte transparaît en fantôme ;
3. prélèvement répété en miroir → recopie le « L' » d'un bout à l'autre ;
4. bandeau opaque + grain synthétique → anneaux concentriques (moiré) ;
5. **bandeau opaque teinté sur la couleur MÉDIANE mesurée (rgb 125,53,11) + grain réel
   prélevé au-dessus, à 34 % en `overlay`** → propre. Les deux filets ornementaux et leurs
   points sont conservés. Police : **Cormorant Garamond** (OFL), la plus proche de la
   romaine d'origine parmi Playfair / Cormorant / EB Garamond.

⚠️ Piège rencontré : capturer le bandeau sans lui donner l'illustration pour fond fait
capturer le BLANC du navigateur là où le masque de fondu est transparent → liseré blanc
autour du bandeau. Le fond de capture doit être le décor lui-même.

### Livrables produits

- `_cover/couverture-ebook.jpg` — 1600 × 2560, face avant, découpée sur la position RÉELLE
  du panneau (x 730 → 1492) et non sur la géométrie idéale. **Utilisable.**
- `_cover/fullwrap-le-second.png` + `couverture-full-wrap.pdf` — aux bonnes cotes
  extérieures (3757/3758 × 2775, 300 ppi) mais **PANNEAUX MAL ALIGNÉS** sur les pliures.
  **NE PAS ENVOYER À L'IMPRESSION EN L'ÉTAT.**

### Recomposition de la 4e et du dos : commencée, pas aboutie

`_cover/composer-wrap.mjs` compose la 4e (cadre à double filet, photo, blocs de texte,
zone code-barres réservée) et le dos (titre + nom en vertical, monogramme WJ) aux cotes
exactes. Deux défauts restants :

- la texture de fond était PRÉLEVÉE dans la maquette et contenait du texte : le panneau
  s'est retrouvé pavé de fragments de phrases. Remplacement par un bruit fractal SVG
  (`feTurbulence`) engagé mais **non abouti** — le filtre appliqué à 1838 × 2775 fait
  expirer la rastérisation. À générer une fois avec `sharp` dans un PNG, puis à référencer.
- la mise en page de la 4e n'a pas encore été relue à l'échelle réelle.

### La sortie propre

Régénérer **l'illustration de face avant seule, sans aucun texte, en 1875 × 2775 px**.
Tout le reste est composable et le dos s'ajustera de lui-même à chaque repagination.

---

## 11. PAGINATION RÉSOLUE + LIVRE REFABRIQUÉ (édition 1.5)

### L'expérience qui a tranché

Dix variantes CSS testées sur la fixture pathologique : TOUTES les `manual` abandonnent,
TOUTES les `auto` passent. Ni la lettrine, ni la justification, ni l'alinéa, ni le
rattrapage des veuves, ni `overflow-wrap`, ni `word-break` n'y changent quoi que ce soit.

Puis l'expérience que je n'avais pas faite — le MANUSCRIT RÉEL, 13 pièces :

|                   | pages | pièces | texte hors page          | abandon |
| ----------------- | ----- | ------ | ------------------------ | ------- |
| `hyphens: auto`   | 96    | toutes | **OUI — pages 40 et 86** | non     |
| `hyphens: manual` | 98    | toutes | **non**                  | non     |

Le contrôle géométrique a détecté la perte exactement là où elle se produit sur le vrai
livre. `manual` la ferme sans rien casser. L'abandon n'existe que sur la fixture synthétique.

**L'arbitrage n'était donc pas « perdre du texte » contre « abandonner »** mais : perdre du
texte EN SILENCE sur un livre réel, contre abandonner BRUYAMMENT (et de façon bloquante) sur
une entrée qu'aucun livre écrit ne produit.

Tests retournés pour dire ce qui est vrai + un second test sur le cas nominal.
**631 tests verts**, typecheck propre. Décision : **D-159**.

### QR retirés

`Book.brand` : `mention-discrete` → `aucune`. Plus aucun code, et les deux pages qui les
portaient (« message aux lecteurs » côté QR, page Axion-IA) disparaissent. Doublement
justifié : ces QR encodaient `/r/<code>`, route que le site ne sert pas.

### ⚠️ PIÈGE RENCONTRÉ — à retenir

La première refabrication (1.4) a rendu **14 contrôles verts au lieu de 15** : le worker
tournait depuis AVANT la modification de `pdf.ts` et fabriquait avec l'ancien module en
mémoire. Le livre portait bien les correctifs de données et de CSS (lus sur disque), mais le
nouveau garde-fou n'existait pas dans le processus. **Après toute modification d'un module
du worker : arrêter le worker, `pnpm bookforge up`, refabriquer.** Seul le COMPTE des
contrôles l'a révélé.

### Édition 1.5 — état vérifié

- **124 pages**, 15/15 contrôles verts, dont « aucun texte poussé hors de la page ».
- **Aucun QR** dans l'EPUB ni le PDF.
- **20/20 figures** réelles, 306–385 ppi. Vérifié page 20 (`quatre-manques`, l'un des sept
  gabarits cassés) : il montre les quatre rubriques réelles, en IBM Plex Sans.
- Run en pause sur `CHECKPOINT-FINAL` (attend la validation de Will).
- Fichiers : `exports/cmstvnvf700017kvoes42ms4y/1.5/`

---

## 12. COUVERTURE — TERMINÉE (2026-08-17, fin de session)

Will a fourni le fond aux cotes exactes : **3759 × 2775 px, 300 ppi**, sans aucun texte,
avec la photo d'auteur en place et la zone code-barres réservée en blanc.

**Vérifié sur le fichier, pas supposé** :

- frontière dos / 1re de couverture à **x = 1921** — exactement là où KDP l'attend ;
- zone code-barres à **2,00 × 1,20 in** (x 3,8767→5,8733 ; y 7,6767→8,8733) — la spec.

### Ce qui a été composé

Tout le texte, en vectoriel, rasterisé à 300 ppi (`_cover/composer.mjs`) :

- **1re** : « Le Second » (Playfair Display), filets ornementaux à points, sous-titre
  « L'employé **IA** qui ne dort jamais » (Cormorant Garamond), « WILLIAMS JULLIN » ;
- **dos** : titre et nom en vertical, monogramme WJ. Largeur 0,2792 in = 7,09 mm à
  124 pages, texte autorisé (≥ 80 pages) ;
- **4e** : sur-titre, accroche, deux paragraphes de pitch, bloc nom + WJ sous la photo,
  trois puces, périmètre, citation du chapitre 4, bio sourcée, cadre à double filet.

### Contrôles PASSÉS, mesurés automatiquement

|                                 | mesuré | exigé |
| ------------------------------- | ------ | ----- |
| marge gauche                    | 130 px | ≥ 112 |
| marge droite                    | 181 px | ≥ 112 |
| marge haute                     | 130 px | ≥ 112 |
| marge basse                     | 125 px | ≥ 112 |
| pixels dans la zone code-barres | **0**  | 0     |

### Livrables

- `_cover/couverture-full-wrap.pdf` — 12,529248 × 9,25 in, MediaBox posée en POUCES
  (un PDF dont la MediaBox est juste évite toute réinterprétation à l'impression) ;
- `_cover/couverture-ebook.jpg` — 1600 × 2560, face avant hors fond perdu ;
- `_cover/wrap-final.png` — le full-wrap 3759 × 2775 à 300 ppi.

Copiés dans `assets/<bookId>/couverture/` et `exports/<bookId>/1.5/kit-kdp/`.

### ⚠️ PIÈGE À CONNAÎTRE

Une prochaine `rebuild-exports` **recompose la couverture par la chaîne** et écrasera ces
fichiers. Après toute refabrication, relancer `node _cover/composer.mjs` puis
`node _cover/livrer.mjs`, et recopier. Le script est déterministe et reprend le fond de Will :
il suffit d'ajuster `X_DOS` / `X_AVANT` si le nombre de pages change.

⚠️ Et si le nombre de pages change, le DOS change de largeur : le fond de Will devra être
régénéré à la nouvelle largeur, ou la composition recalée.
