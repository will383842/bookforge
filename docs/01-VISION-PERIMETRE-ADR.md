# 01 — Vision, périmètre, décisions d'architecture

## 1. Vision

BookForge est l'usine personnelle de Will pour produire des livres de niveau « référence » : je saisis un titre et quelques options, l'outil produit seul un livre complet, illustré, jugé par 17 juges IA, traduit en anglais natif, fabriqué pour tous les formats Kindle (+ audio), avec kit de publication — et me demande UNE validation humaine guidée avant la sortie. L'intention produit complète est dans l'annexe 99 (architecture V2.3) : le présent dossier la traduit en spécifications d'implémentation.

## 2. Périmètre V1 (ce que l'autopilot doit coder)

INCLUS : pipeline complet FR + EN (texte, visuels, couverture, EPUB, PDF print, kit KDP, rapport qualité), Tribunal 17 juges FR/EN, 8 moules éditoriaux + moule fiction (structure prête, calibration fiction différée), personas et profils de narration, banc d'essai des livres-artefacts, éditions/mises à jour, UI complète (doc 14), sauvegardes, Livre d'Or de test.
DIFFÉRÉ (V1.1+) : pipeline audio complet (l'adaptation orale U1 est incluse, la synthèse/mastering est un module branché ensuite), agent de veille des politiques plateformes, mémoire anti-redondance inter-livres avancée, calibration fiction.
EXCLU : tout upload automatique vers KDP/plateformes (interdit — CGU), multi-utilisateurs, cloud.

## 3. Décisions d'architecture (ADR) — figées, l'autopilot ne les rediscute pas

**ADR-1 — Application locale mono-utilisateur.** Next.js sert l'UI sur `localhost`; aucun compte, aucune authentification web (l'OS protège la machine). Toutes les données restent sur le disque local, sous un répertoire racine unique `~/BookForge/` (base, assets, exports, sauvegardes).

**ADR-2 — Génération via l'abonnement Claude Max, PAS d'API facturée.** Toute la génération LLM passe par le **Claude Agent SDK / Claude Code** authentifié avec votre compte Max (doc 05). Conséquences assumées : (a) les quotas Max (fenêtres de 5 h + limite hebdomadaire) sont une contrainte de premier ordre — la passerelle LLM sait se mettre en pause et reprendre seule ; (b) la recherche web des étapes de recherche utilise l'outil de recherche intégré de Claude (inclus dans l'abonnement) — pas de clé Brave/Tavily obligatoire ; (c) un livre peut prendre plus de temps calendaire qu'en API (pauses de quota) — l'UI l'affiche honnêtement.

**ADR-3 — Images de couverture : poste séparé, hors abonnement.** L'abonnement Claude ne génère pas d'images. Trois modes dans l'outil, au choix par livre : (1) clé API OpenAI Images facultative (quelques centimes par fond de couverture) ; (2) import manuel d'une image (vous la générez où vous voulez et la déposez) ; (3) couverture 100 % typographique/géométrique générée en SVG local (aucun coût, rendu sobre et pro). Les schémas et graphiques internes, eux, sont TOUS générés localement (Mermaid/Chart.js) : zéro dépendance image pour le corps du livre.

**ADR-4 — PostgreSQL + Redis via docker-compose.** Un seul `docker compose up -d` lance les deux. Rejeté : SQLite (fragile pour des runs de plusieurs heures avec écritures concurrentes des workers) ; rejeté : queue maison en mémoire (BullMQ apporte la persistance, les retries et la reprise, déjà maîtrisés sur vos plateformes).

**ADR-5 — Monorepo pnpm + Turborepo, TypeScript strict partout.** Paquets : `apps/studio` (UI Next.js), `apps/worker` (pipeline BullMQ), `packages/db` (Prisma), `packages/llm` (passerelle Claude Max), `packages/prompts` (les 57 gabarits), `packages/tribunal` (juges), `packages/fabrication` (EPUB/PDF), `packages/shared` (types, machine à états).

**ADR-6 — Le Markdown enrichi est le format pivot du manuscrit.** Tout le texte vit en Markdown + balises maison (`{{fig:...}}`, `{{encadre:...}}`, `{{aretenir}}`, `{{lexique:terme}}`) ; la fabrication (doc 13) compile ce pivot vers EPUB/PDF. Aucune étape ne manipule du HTML à la main.

**ADR-7 — Traçabilité totale.** Chaque appel LLM (prompt exact envoyé, réponse, modèle, durée, tokens estimés) est journalisé en base, lié à l'artefact produit. C'est ce qui rend les livres améliorables et les bugs diagnosticables.

**ADR-8 — Mode simulé (mock) de la passerelle LLM.** Toute la chaîne doit tourner SANS Claude (réponses simulées déterministes) pour les tests et le développement. C'est une exigence de testabilité non négociable (doc 16).

**ADR-9 — L'humain valide, toujours.** Le checkpoint de publication (rapport qualité + lecture guidée) est bloquant et non désactivable. « Full auto » s'arrête à « prêt pour votre validation ».

**ADR-10 — Conformité d'usage Claude Max.** La passerelle respecte les conditions d'utilisation de l'abonnement : un seul utilisateur (vous), pas de partage de session, pas de parallélisme agressif visant à contourner les quotas — la file d'attente sérialise raisonnablement les appels. Si Anthropic fait évoluer les règles d'usage de l'Agent SDK sous abonnement, la passerelle a un mode API-key de repli (même interface, changement de config).

## 4. Critères de réussite du projet (mesurables)

1. Depuis un titre saisi dans l'UI, sans autre intervention : un EPUB FR zéro erreur epubcheck + PDF print + kit KDP + rapport qualité complet, en une seule commande de lancement.
2. Le pipeline survit à : coupure de la machine, quota Max atteint, erreur réseau — et reprend seul où il en était.
3. La version EN passe le Tribunal complet EN (pas seulement une traduction).
4. Un livre publié peut recevoir une mise à jour ciblée (un chapitre, les visuels, ou re-test des artefacts) sans régénérer le reste.
5. Chaque exigence des docs 04-15 est couverte par au moins un test automatisé (doc 16).
