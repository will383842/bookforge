# 17 — PLAYBOOK AUTOPILOT : coder BookForge de bout en bout dans Claude Code

Ce document est le point d'entrée du codage. Il est écrit pour être exécuté par **Claude Code (Opus) en autopilot**, sans intervention humaine entre les lots, avec vérifications continues. Rien d'autre n'est à décider : les specs sont les docs 01-16.

## 1. Mise en place (5 minutes, humaine)

1. Créer un dépôt vide `bookforge`, y copier le dossier `docs/` — les **21 fichiers** : 00 à 19 **plus l'annexe 99, obligatoire** (elle est référencée normativement par les lots 3, 4 et 6 : PARTIE C rôles des prompts, PARTIE D grilles des juges, PARTIE M fiction, PARTIES K kit KDP).
2. Y créer `CLAUDE.md` avec le contenu du §2.
3. Lancer Claude Code dans le repo, coller le PROMPT MAÎTRE (§3). C'est tout.

## 2. `CLAUDE.md` (à placer à la racine — les règles permanentes de l'autopilot)

```markdown
# BookForge — Règles de codage autonome

- Les specs sont dans docs/ (01→19). Elles PRIMENT sur toute intuition. Écart nécessaire
  → l'inscrire dans DECISIONS.md (quoi, pourquoi, impact) et continuer.
- Avancer lot par lot (docs/17, §4). INTERDIT de commencer un lot si le gate du
  précédent n'est pas vert. INTERDIT de désactiver/ignorer un test pour passer un gate.
- À chaque lot : coder + tests du lot (docs/16) + `pnpm gate` + relecture adversariale
  (§5) + corriger + commit conventionnel (`lot-N: …`). Puis lot suivant, sans pause.
- TypeScript strict, zod aux frontières, aucun `any` non justifié, aucun secret en dur.
- Toute fonctionnalité touchant quota Claude, fichiers utilisateur ou argent (calculs KDP)
  = tests obligatoires AVANT implémentation (TDD sur ces zones).
- Si une ambiguïté réelle bloque : choisir l'option la plus simple compatible avec les
  docs, la noter dans DECISIONS.md, continuer. Ne JAMAIS s'arrêter pour demander.
- Journal de bord : append dans PROGRESS.md à chaque fin de lot (fait, décisions, dette).
```

## 3. PROMPT MAÎTRE (à coller dans Claude Code pour tout lancer)

> Lis `CLAUDE.md` puis `docs/00` et `docs/17` en entier. Exécute le plan de lots du §4 de docs/17 dans l'ordre, en autopilot complet : pour chaque lot — implémente selon les docs référencés, écris les tests exigés par docs/16, exécute `pnpm gate` jusqu'au vert, lance la relecture adversariale du §5 et corrige les écarts, commit, passe au lot suivant. Ne t'arrête qu'à la fin du lot 10, ou si un gate reste rouge après 5 tentatives sincères de correction (dans ce cas : documente précisément le blocage dans BLOCKED.md et passe aux parties non dépendantes). Commence maintenant par le lot 0.

## 4. Les 11 lots (ordre strict ; « Gate » = conditions TOUTES vertes pour continuer)

**Lot 0 — Socle.** Monorepo pnpm/Turborepo, TS strict, ESLint/Prettier, docker-compose (pg16+redis7), `scripts/install.sh`, commande `bookforge doctor` (docs 02-03), CI locale `pnpm gate` (squelette). *Gate : install.sh sur machine nue OK ; doctor affiche l'état réel ; gate vert.*

**Lot 1 — Données.** Schéma Prisma complet (doc 04) + schémas zod miroirs + migrations + seeds idempotents (moules, juges, profils, gabarits vides) + sauvegarde/restauration (doc 18). *Gate : migrate+seed rejouables ; test restore ; typage db exporté.*

**Lot 2 — Passerelle LLM.** `packages/llm` complet (doc 05) : ClaudeMaxGateway, MockGateway (mécanique générique + fixtures de démonstration ; les fixtures complètes du Livre d'Or arrivent au lot 3 avec les schémas), file à priorités concurrence 1, quotas/pauses/retries, journalisation LlmCall, mode RECORD, support attachments images. *Gate : tests d'intégration passerelle (schéma, retry, pause quota simulée, appel hors-run) ; `bookforge smoke --real` documenté (non exécuté en CI).*

**Lot 3 — Pipeline & prompts.** Machine à états + DAG + jobs BullMQ (doc 06), parseur pivot + validateur de structure (doc 09), compilateur de prompts + linter + juge des prompts + PromptSnapshot (doc 07), moules/options (doc 10), **rédaction des 57 prompts** conformes aux contrats + leurs 57 schémas zod + fixtures Livre d'Or complètes. *Gate : Livre d'Or jusqu'au manuscrit complet en mock ; kill-resume test vert ; VÉRIF-PROMPTS opérationnelle sur les 57.*

**Lot 4 — Tribunal + Banc d'essai.** 17 juges FR + 5 juges fiction (doc 08), boucles, citations vérifiées, double jury, arbitrage humain (modèle de données + API), rapport qualité ; banc d'essai des artefacts avec `ClaudeRunner` (doc 10 §5 — les runners OpenAI/Gemini optionnels arrivent au lot 10). *Gate : Livre d'Or avec verdicts (échec en boucle 1 → convergence boucle 2) + artefact-prompt testé via mock ; test de non-convergence → arbitrage.*

**Lot 5 — Visuels & couverture.** Atelier images complet + studio couverture (doc 11). *Gate : Livre d'Or avec 3 visuels rendus + couverture SVG composée exportée aux 2 formats ; J11 mock branché.*

**Lot 6 — Fabrication.** EPUB + PDF print + kit KDP + validations (doc 13). *Gate : **epubcheck zéro erreur sur le Livre d'Or** ; golden files ; poids et calculs KDP testés.*

**Lot 7 — Traduction EN.** Doc 12 + juges EN (seeds + branchement). *Gate : Livre d'Or EN complet en mock, balises préservées, EPUB EN valide.*

**Lot 8 — Studio (UI).** Tous les écrans (doc 14), websocket temps réel, wizard, checkpoint, éditeurs. *Gate : les 6 exigences UX en Playwright + parcours complets verts ; build production OK.*

**Lot 9 — Éditions & mises à jour.** Doc 15 intégral. *Gate : chaque `kind` de run partiel testé ; Livre d'Or : update-chapter puis translate-sync puis refabricate verts.*

**Lot 10 — Durcissement.** Doc 18 (sauvegardes auto, chiffrement pratique des secrets, journal), runners OpenAI/Gemini optionnels du banc d'essai (doc 10 §5), polissage UX des états d'erreur, revue de couverture, TODO/dette apurés, `docs/RUNBOOK.md` final (exploitation quotidienne). *Gate : `pnpm gate` complet < 10 min ; couverture aux seuils ; audit final §5 sans écart critique.*

## 5. Relecture adversariale de fin de lot (obligatoire, automatisée par l'autopilot)

À chaque fin de lot, lancer DEUX sous-agents indépendants : **(a) Conformité** — relit le(s) doc(s) du lot et liste chaque exigence non ou mal implémentée, avec fichier/ligne ; **(b) Casseur** — cherche activement à casser ce qui vient d'être codé (cas limites, concurrence, entrées absurdes, quota au pire moment) et écrit les tests qui reproduisent ses trouvailles. Corriger tout écart critique/important avant le commit de lot. Consigner le rapport dans `reviews/lot-N.md`.

## 6. Après le lot 10 (retour à l'humain)

1. `bookforge smoke --real` (un chapitre réel via votre Claude Max) — validation de l'intégration.
2. `bookforge calibrate` avec vos livres exemples — étalonnage des juges (doc 08 §2).
3. Premier livre pilote réel, court (~8 000 mots) pour mesurer quota/durée réels → ajustement du modèle de coût affiché par le wizard.
4. Puis production réelle.
