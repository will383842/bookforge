# Relecture adversariale — lot 7 « Traduction EN » (2026-08-05)

Protocole : docs/17 §5. Deux sous-agents indépendants sur l'état du dépôt après le
commit principal du lot (`909685f`).

---

## A. Rapport CONFORMITÉ

Documents relus intégralement : docs/12, docs/17 §4, docs/08, docs/13 §1.5, docs/04,
annexe 99 E.0, D-028 à D-030. Suites EXÉCUTÉES : Livre d'Or 47/47 (78,7 s, base réelle
et epubcheck réel), prompts 107/107, worker 107/107.

### Confirmé tenu (vérifié, pas supposé)

- **Vérification post-T2 réellement mécanique** : inventaire relevé sur la VRAIE source
  française (jamais sur le `preservedTags` déclaré par le modèle), comparaison
  SÉQUENTIELLE donc l'ordre est testé, figKeys comparées, `walkPivot` descendant dans
  les enfants de blocs, écart LEVÉ avant toute écriture en base.
- **EN complet en pièces** (7/7, préambule → essentiel), titres extraits du contrat
  `# …`, inventaire de balises EN === FR.
- **EPUB EN valide** : `epubcheckOk` sur epubcheck réel, `dc:language en`, nav anglais,
  dossier `1.0-en/` séparé, édition à part entière.
- **T1 conforme §1.1** (un concept = un terme, voix réinventée, adaptations avec leur
  force, `doNotTranslate` couvrant les concepts-signatures), **T2 conforme §1.2** sur la
  consigne (« réécris en auteur natif »), **Tribunal EN** qui siège réellement avec les
  grilles EN, **T4 durci** (7 familles de calques, ≥ 3 reproches cités ET réécrits),
  **kit EN honnête** (rien de traduit du kit FR, le manque est DIT).
- **Linter** : exemption ciblée — seule la cohérence de langue est levée pour la famille
  T, tous les autres contrôles restent actifs.

### Écarts trouvés → corrigés avant la clôture

- **C1 (critique)** — _« Le Livre d'Or EN est un manuscrit FRANÇAIS étiqueté `en` »_ :
  les 7 fixtures T2 contenaient le texte source verbatim, seuls les en-têtes étaient
  anglais. Conséquence : le Tribunal EN a « validé » du français, T4 a noté 8,8 un texte
  français, et la typographie anglaise n'était jamais exercée. **Corrigé** : les 7
  fixtures sont réécrites en anglais natif (titres traduits, adaptations culturelles de
  la bible employées, ±5 % de longueur), balises identiques en nombre/type/ordre
  vérifiées par trois passes dont le vrai parseur pivot ; les 14 fixtures de verdicts EN
  sont recitées depuis le texte anglais — leurs citations françaises auraient été
  rejetées par le contrôle de citation de `runJudge`, ce qui était la même famille de
  vert menteur. **Un test anti-marqueurs français + typographie** garde désormais le
  corps de chaque pièce EN.
- **C2 (critique)** — _Contradiction non documentée sur `{{lexique:terme}}`_ : le
  gabarit impose le terme anglais, la vérification l'autorise, le test de gate exigeait
  l'égalité stricte. **Tranché et écrit** (D-031 §2) : le terme se traduit, la figKey
  jamais ; le test mappe les valeurs par le glossaire T1 avant de comparer.
- **C3 (critique)** — _Visuels EN (docs/12 §1.3) absents sans dette datée._ **Daté** :
  D-031, lot 9 (le re-rendu par locale est le mécanisme d'un `regenerate-visuals`).
- **I1** — D-031 cité partout, écrit nulle part : **écrit** (10 arbitrages, 7 dettes).
- **I2** — _J5-anti-redondance siégeait DEUX FOIS_ au Tribunal EN (un appel opus payé en
  trop à chaque run) : **corrigé** (`new Set`), test ajusté à 14 juges distincts.
- **I4** — _Le rapport qualité de l'édition EN restait NULL_, donc le checkpoint EN
  n'aurait eu aucune matière : **corrigé**, l'édition traduite naît au Tribunal de sa
  langue et porte son rapport (sans lisibilité mécanique — l'indice est français).
- **I5** — _La traduction partait AVANT la validation du FR_ : **corrigé**, `T1:<locale>`
  dépend du double jury / contrôle de marque (docs/12 §1 : « après validation du FR »).
- **I6** — _`calibrate --lang en` non câblé_ : **corrigé**, drapeau ajouté et corpus
  filtré PAR LANGUE (étalonner des juges anglais sur des textes français mesurerait
  autre chose) ; corpus anglais daté.
- **M2** — kit EN sans PDF ni couvertures : **corrigé**. **M4** — exemption de lint
  `startsWith("T")` trop large : **corrigé** en `/^T\d-/`.

### Écarts DATÉS (D-031) plutôt que corrigés

I3 (14 juges + T4 au lieu des « 17 » de docs/12 — J11/J16/J12 absents, l'écart est
avoué), Bureau du Buzz EN et titre EN (lot 9), checkpoint EN (écran, lot 8), corpus
d'étalonnage anglais (lot 10), pièce lexique par langue (lot 9), citations de T4 non
vérifiées mécaniquement (lot 9), M1/M3/M5.

### Verdict du relecteur

« Formellement vert […] mais la démonstration est creuse sur le fond : le corps du
"livre EN" du gate est resté français, le contrat lexique se contredit, les visuels EN
n'existent pas, et D-031 n'est pas écrite. Le lot ne doit pas être clos sans : fixtures
T2 réellement anglaises, arbitrage lexique tranché et testé, C3 daté, D-031 écrit, et le
doublon J5 corrigé. » **Les cinq conditions sont remplies**, et le gate a été rejoué
vert après corrections (331 s, Livre d'Or 49/49).

---

## B. Rapport CASSEUR

66 tests d'attaque en 6 fichiers `*.casseur.test.ts` (contexte, persisteurs, tribunal de
locale, fabrication, linter, plan) — CONSERVÉS comme gardes. 8 défauts réels, tous
corrigés ; les sentinelles sont retournées et figent le comportement durci. Trois de ses
cibles avaient déjà été corrigées pendant sa chasse par la relecture de conformité : il
les a converties en gardes « DÉFAUT CORRIGÉ », ce qui les verrouille.

### Cassures RÉELLES → corrigées

- **B1 (majeur) — T3 remplaçait la PREMIÈRE occurrence d'une ancre ambiguë, en silence.**
  Pour un harmonisateur dont le métier est d'unifier la terminologie PARTOUT, c'était le
  pire repli : moitié « safe copy », moitié « backup copy », étape déclarée faite.
  **Corrigé** : T3 passe par `appliquerEditions`/`exigerApplication`, la mécanique
  d'ancres de W4/W6 — une ancre présente deux fois est REFUSÉE.
- **B2 (majeur) — Un fix T3 pouvait DÉTRUIRE une balise** (`{{fig:…}}` → « the diagram
  above ») sans re-vérification : T3 tourne APRÈS T2, et le contrôle post-T2 ne dit rien
  de ce que T3 vient de faire. **Corrigé** : l'inventaire est recompté après application,
  pièce par pièce.
- **B3 (moyen) — La continuité EN mentait** : « NONE — this is the first chapter » au
  chapitre 3, parce que les T2 étaient tous parallèles sur T1. **Corrigé** : les
  chapitres se traduisent EN SÉQUENCE comme ils s'écrivent, et le résumé fourni est
  NOMMÉ pour ce qu'il est (`sourceSummaryFr`) au lieu de faire passer du français pour
  de l'anglais.
- **B4 (moyen) — Deux concepts fusionnés par le lexique passaient** : `{{lexique:x}}` +
  `{{lexique:y}}` → deux fois `{{lexique:backup}}`. **Corrigé** : le nombre de termes
  DISTINCTS doit survivre à la traduction.
- **B5 (moyen) — Un `#` nu volait la première phrase du corps** comme titre, la retirant
  du livre publié (`\s+` avalait le saut de ligne). **Corrigé** : `[ \t]+`.
- **B6/B7 (mineurs) — T1** : deux sources vers le même terme cible fusionnaient en
  silence (note du second perdue) ; une paire vide créait une entrée de glossaire au
  terme vide. **Corrigés** : collision refusée avec les deux concepts nommés, chaînes
  vides écartées.
- **B8 (mineur) — `T2:en:chapitre:0` servait l'INTRODUCTION** comme chapitre source,
  alors que le message d'erreur jurait « rien à traduire ». **Corrigé** : filtre sur le
  kind, dans le contexte comme dans le persisteur.

### Attaques qui ont TENU (58 gardes vertes)

Post-T2 : balise perdue au MILIEU (message juste malgré le décalage d'index), balise
ajoutée, figKey traduite, ordre inversé, `{{lexique:}}` vide → erreur de syntaxe pivot
avant toute écriture ; rien n'entre en base sur refus. Tribunal EN : 14 juges distincts
un appel chacun, reprise idempotente à zéro verdict repayé, override qui lève le gel
sans rappeler le juge, quota au 8e juge → pause typée et reprise qui complète.
Fabrication : édition sœur RÉUTILISÉE, la course `findFirst`/`create` ne peut pas
dupliquer (contrainte unique), kit EN sans EPUB refusé, zéro texte français recopié.
Linter : l'exemption fait un vrai travail et ne joue pas en `fr` ; tous les autres
contrôles s'appliquent intégralement à T2. Plan : aucune étape T2 fantôme pour un moule
sans préambule, T3 attend toutes les T2, DAG bilingue valide pour les deux moules.

Bilan : 66 attaques, 8 cassures réelles corrigées en production, aucune neutralisée côté
test. Gate rejoué vert après corrections : 331 s, 900 tests unitaires, Livre d'Or 49/49.
