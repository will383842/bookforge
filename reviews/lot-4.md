# Relecture adversariale — lot 4 « Tribunal + Banc d'essai » (2026-08-05)

Protocole : docs/17 §5. Deux sous-agents indépendants sur l'état du dépôt après le premier
commit du lot (`ec1302f`).

---

## A. Rapport CONFORMITÉ

Documents relus intégralement : docs/08, annexe 99 PARTIE D + L.3, docs/10 §5, docs/06 §2,
docs/16, D-026. Les 44 grilles ont été échantillonnées (14 juges FR et EN) contre le
tableau D.1 de l'annexe. Le relecteur a EXÉCUTÉ les suites — y compris le Livre d'Or et le
test d'arbitrage — plutôt que de les croire sur parole.

### Confirmé tenu (vérifié, pas supposé)

- Les 44 grilles (22 × 2 langues), EN réellement distinct (J1-EN sur les listes de
  fréquence anglaises, J9-EN « English Language Judge »), ancres concrètes — dont l'ancre
  littérale de l'annexe « un lecteur motivé finit le chapitre mais ne le recommande pas ».
- Citations vérifiées sur TOUS les verdicts par l'unique chemin `runJudge` ; paraphrase
  refusée ; note calculée jamais lue ; grille couverte exactement.
- 3 boucles max, aucun abaissement de seuil nulle part ; arbitrage : gel, relance sans
  arbitrage = re-gel à zéro appel, override, reprise sans repaiement — prouvé en exécution.
- Gate docs/17 §4 littéral : échec J6 boucle 1 → W1 réellement appliqué → convergence
  boucle 2 ; artefact-prompt exécuté et jugé via mock ; non-convergence → arbitrage.
- Double jury complet + J5/J17/J13, ordre mélangé reproductible (D-026 §3), coutures J17.
- Indépendance des juges : rien ne leur passe ni prompts d'écriture ni verdicts d'autrui.
- Lisibilité mécanique couverte à 100 % ; `packages/tribunal` à 99,4 %.
- Cibles non couvertes DATÉES : J11 → lot 5, J12 → V1.1, Tribunal EN → lot 7.

### Écarts trouvés → corrigés avant la clôture

- **C1 (critique)** — _La boucle qualité fiction était cassée par construction_ :
  `loadJudges` substituait J-F1..J-F5 à J1/J3/J14, mais `PASS_BY_JUDGE` ne mappait aucun
  juge fiction — le premier refus d'un J-F\* levait `CONFIG_INVALID` au lieu de réécrire,
  et le moule `roman` est seedé : le chemin était atteignable. **Corrigé** : table
  complétée (intrigue, personnages, continuité, émotion → W1 ; prose → W2).
- **I1 (important)** — _Les « comparaisons d'étalonnage » du rapport qualité étaient
  mortes_ (docs/08 §4) : le schéma les prévoyait, `buildQualityReport` les acceptait,
  personne ne les passait — `calibrate` affichait sa mesure puis la perdait dans le
  terminal. **Corrigé** : la mesure est persistée sous la racine de données
  (`calibration/dernier-etalonnage.json`) et jointe au rapport de chaque édition ; fichier
  illisible ⇒ avertissement journalisé, jamais un livre bloqué.
- **I2 (important)** — _La lisibilité archivée pouvait décrire un texte remplacé_ : le
  `TribunalResult` retournait les métriques de la version PRÉ-boucles alors que W1/W2/W3
  avaient pu réécrire le chapitre. **Corrigé** : re-mesure du texte final avant de
  conclure — le rapport décrit ce qui part en fabrication.
- **M4 (mineur)** — _J3-Exactitude jugeait les liminaires et le re-jugement sur diff SANS
  FactBase_ : il « croisait avec la FactBase » de mémoire. **Corrigé** : il la reçoit
  partout où il siège.
- _(Corrigé avant la relecture, en anticipation)_ : une pause quota au milieu d'une salve
  de 12 juges était comptée comme un échec d'étape ; elle met désormais le run en
  `paused_quota` avec tentative rendue (docs/06 §5).

### Écarts DATÉS (D-027) plutôt que corrigés

- **I3** — Les seuils de couverture de docs/16 §2 ne sont ni tous atteints (global 78,3 %,
  shared 79,1 %, cli 78,2 % — contre 80 % visés) ni IMPOSÉS par le gate ; et
  `apps/worker/src/tribunal.ts` n'est couvert que par le Livre d'Or, hors mesure. Les
  seuils bloquants sont armés au lot 10 (D-007) ; la dette est nommée pour qu'ils ne
  soient pas armés sur une illusion.
- **M1** — Les bornes de lisibilité ne « vivent » pas dans le moule : le durcissement passe
  par le proxy « J1 surchargé > 8,5 ». Champ de config à ajouter quand un moule en aura
  besoin.
- **M2** — « J1 à 9 si promesse de simplicité » : le chemin moule→juge→verdict existe et
  est testé unitairement, mais rien ne relie le TITRE du livre à cette surcharge.
- **M3** — `arbitrateVerdicts` sur refus est un no-op sans trace auditable ; la sortie
  d'un refus est l'édition manuelle + run de mise à jour (lot 9).
- **M5** — Les extraits comparatifs se limitent aux sampleTexts du persona (N.7) ; les
  « meilleurs comparables du marché issus de S3 » de l'annexe D.2 n'alimentent pas encore
  le jugement comparatif.
- **M6** — Le chemin « sorties du banc → fiches du livre » (les VRAIES sorties imprimées,
  L.3) appartient à la fabrication : lot 6.

### Verdict du relecteur

« Le gate du lot 4, tel que docs/17 §4 le formule, est réellement atteint — je l'ai
exécuté. » Les trois écarts substantiels derrière le gate (C1, I1, I2) sont corrigés
ci-dessus.

---

## B. Rapport CASSEUR

Mission : casser le tribunal, pas le relire. 50 tests d'attaque écrits contre l'état
`ec1302f`, répartis en 7 fichiers `*.casseur.test.ts` (readability, verdict, loop, bench,
report, worker/tribunal, calibrate) — CONSERVÉS dans la suite comme gardes permanentes.
Incident auto-déclaré par le casseur : un de ses tests a créé un vrai fichier
`calibration/dernier-etalonnage.json` sous la racine de données réelle ; fichier et
dossier supprimés, aucune donnée réelle perdue, et le test réécrit sur un répertoire
temporaire.

### Cassures MAJEURES (le tribunal rendait un verdict faux) → corrigées

- **B-MAJ1 — Le rapport qualité bilingue avalait le refus anglais.** La clé d'agrégation
  de `buildQualityReport` était `judgeKey|targetType|targetId` : le verdict FR « pass »
  et le verdict EN « refus » du même juge sur la même cible s'écrasaient — un refus
  disparaissait du rapport selon l'ordre d'arrivée. **Corrigé** : la langue fait partie
  de la clé (`judgeKey|language|targetType|targetId`).
- **B-MAJ2 — Une salve interrompue « convergeait » à la reprise.** Quota atteint au 7ᵉ
  juge d'une salve de 12 : à la reprise, la boucle voyait « aucun refus archivé cette
  boucle » et CONCLUAIT — 5 juges n'avaient jamais siégé. **Corrigé** : reprise
  idempotente PAR JUGE — une boucle n'est complète que si chaque juge actif a un verdict
  archivé ; les juges déjà passés sont sautés, les manquants siègent, et seulement alors
  la convergence est évaluée.

### Cassures RÉELLES (comportement faux sur entrée légitime) → corrigées

- **B1 (readability)** — La protection des abréviations remplaçait `etc.` AU MILIEU d'un
  mot (`fetch.` → faux découpage) : ancrée sur frontière de mot (début, espace, `(«"'’`).
- **B2 (readability)** — Les élisions françaises (`l'usine`, `d'abord`, `qu'il`) étaient
  comptées comme mots RARES entiers : `normaliserMot` normalise l'apostrophe puis
  dépouille le préfixe d'élision avant la recherche en liste de fréquence.
- **B3 (readability)** — Un terme de glossaire était compté par sous-chaîne : `art` dans
  « partout » comptait comme occurrence. Comptage borné `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])`,
  avec échappement regex des termes.
- **B4 (verdict)** — Une citation d'une lettre (« e ») vérifiait mécaniquement partout :
  l'obligation de citation devenait contournable par citation vide de sens. Durci :
  moins de `MIN_QUOTE_SIGNIFICANT_CHARS = 3` caractères signifiants après normalisation
  ⇒ citation déclarée introuvable. Le test-sentinelle du casseur (« le jour où on la
  durcit, ce test le dise ») s'est déclenché comme prévu et fige le nouveau comportement.
- **B5 (bench)** — Deux cas de test à l'entrée IDENTIQUE passaient le compteur « ≥ 2
  cas » : l'artefact était validé sur UN cas réel, et la seconde attente n'était jamais
  montrée à J16. `runBench` lève si les entrées ne sont pas différentes (L.3, littéral).
- **B6 (bench)** — Une sortie VIDE de runner était archivée comme « vraie sortie » du
  livre : levée mécanique, pas déléguée au jugement de J16 (le contrat vaut pour les
  futurs runners OpenAI/Gemini du lot 10).
- **B7 (calibrate)** — Un corpus sans note humaine produisait zéro entrée, zéro panne,
  sortie 0 — et ARCHIVAIT la mesure vide par-dessus la dernière mesure réelle. Zéro
  entrée ⇒ sortie 1, et la mesure vide n'écrase JAMAIS la précédente.

### Attaques qui ont TENU (comportements prouvés, figés par les tests)

- Paraphrase, citation tronquée-recollée, citation trans-frontières de paragraphes :
  refusées ; normalisation (espaces, casse, guillemets, apostrophes) sans faux positifs.
- Note lue du modèle IGNORÉE dans tous les cas — y compris `10/10` dans le texte libre.
- 3 boucles maximum : aucune séquence de refus n'en obtient une 4ᵉ ; aucun chemin ne
  baisse un seuil ; `humanOverride` ne touche que le DERNIER verdict de la cible.
- Double jury : ordre inversé reproductible, verdicts distincts des verdicts du jury 1.
- Quota à CHAQUE position d'une salve de 12 juges (test paramétré) : toujours
  `paused_quota`, tentative rendue, reprise sans re-payer les juges déjà passés.
- W3 déclenché par bornes mécaniques ne consomme JAMAIS de boucle de juge.
- Étalonnage : fichier corrompu ⇒ avertissement, jamais un livre bloqué.

Bilan : 50 attaques, 9 cassures réelles (2 majeures) — toutes corrigées en production,
aucune neutralisée côté test. Suite complète : 222 tests verts, gate vert (162 s).
