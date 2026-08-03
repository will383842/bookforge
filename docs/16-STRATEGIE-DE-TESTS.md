# 16 — Stratégie de tests : les « nombreux tests et croisements »

Principe : chaque exigence des docs 04-15 a un test. L'autopilot code les tests AVEC chaque lot (jamais après), et les gates du Playbook (doc 17) les exécutent tous à chaque lot.

## 1. Pyramide

**Unitaires (Vitest, rapides, des centaines)** — parseur du pivot (balises, erreurs) ; validateur de structure doc 09 ; linter de prompts (niveau 1) ; compilation des prompts (variables, éditions utilisateur préservées) ; machine à états (transitions légales/illégales, inputHash) ; calcul dos de couverture ; **les sept invariants du panneau arrière (doc 11 §4.4), un test chacun — dont la zone code-barres, testée par intersection géométrique avec une couche volontairement débordante, et le seuil de pages du texte de dos, testé de part et d'autre du seuil** ; calcul redevances/poids ; adaptation longueur→chapitres ; vérification mécanique des citations des juges ; **indices de lisibilité (doc 08 §1 bis) sur textes fixtures de difficulté connue, bornes vérifiées de part et d'autre** ; **discipline recto des liminaires (doc 09 §3) — un jeu de longueurs qui décale la parité et force l'insertion de blanches** ; **génération des QR : un `campaignCode` par édition, format et destination portés par l'URL (`?f=`, `?d=` — doc 09 §6), chaque QR du livre (page 5, page Axion-IA) rastérisé puis relu par un décodeur, y compris au plus petit corps autorisé, et absence prouvée au niveau de marque « aucune »** ; **abréviation des titres longs pour les en-têtes courants** ; schémas zod des 57 sorties de prompts (fixtures valides ET invalides).

**Intégration (Vitest + Postgres/Redis de test, MockGateway)** — chaque étape du DAG isolée (entrée en base → job → artefacts attendus en base/disque) ; boucle juge→réécriture→re-juge jusqu'à convergence et jusqu'à arbitrage ; re-jugement sur diff (N.5) ; runs partiels de mise à jour (chaque `kind` du doc 15) ; traduction avec préservation des balises ; pause quota simulée → reprise ; kill du worker mi-run → reprise sans doublon (test de robustesse n°1) ; commande restore depuis sauvegarde.

**Le LIVRE D'OR (test e2e maître, en CI locale à chaque lot)** — un livre fixture complet (« Guide de test », 3 chapitres, ~4 500 mots — créé en mode test qui élargit les bornes du wizard, exception documentée, 2 schémas, 1 graphique, 4 termes de lexique, 1 artefact-prompt) généré de bout en bout en MockGateway : wizard → pipeline → Tribunal (verdicts fixtures dont 1 échec en boucle 1) → visuels → fabrication → **epubcheck zéro erreur** → PDF intérieur → **full-wrap avec 4e composée, sept invariants verts** → kit KDP → traduction EN → mise à jour d'un chapitre → re-fabrication. Durée cible < 5 min. Toute évolution qui casse le Livre d'Or bloque le lot. Les sorties (EPUB, PDF, kit) sont comparées à des **golden files** (diff structurel, pas binaire strict).

**E2E UI (Playwright)** — les 6 exigences UX contractuelles du doc 14 §3 + parcours : créer un persona, lancer un livre, suivre la génération (événements simulés), éditer un chapitre, passer le checkpoint, télécharger le kit, lancer une mise à jour.

**Tests « réels » (manuels assistés, hors CI)** — `bookforge smoke --real` : UN chapitre réel via Claude Max (consomme du quota, lancé volontairement) pour valider l'intégration SDK à chaque montée de version ; `bookforge calibrate` (doc 08) pour l'étalonnage des juges sur vos livres exemples.

## 2. Croisements (vérifications croisées exigées)

- Chaque module écrit par l'autopilot est relu par un **agent relecteur indépendant** avec le doc de spec correspondant (« le code respecte-t-il chaque point ? liste des écarts ») — écarts = corrections avant gate (doc 17).
- Revue de cohérence inter-docs à chaque fin de lot : l'agent vérifie que ce qui a été codé n'a pas contredit un doc voisin (ex. un champ ajouté en base sans son schéma zod).
- Couverture : seuil 80 % sur `packages/*` (hors UI), 100 % sur machine à états, parseur pivot, linter de prompts, calculs KDP.

## 3. Qualité continue

`pnpm gate` = tsc --noEmit + eslint + prettier check + vitest + Livre d'Or + build studio/worker. C'est LA commande des gates du Playbook ; elle doit rester < 10 min.
