# 02 — Architecture système locale

## 1. Vue d'ensemble

```
┌─────────────────────────────── VOTRE ORDINATEUR ───────────────────────────────┐
│                                                                                 │
│  apps/studio (Next.js, localhost:4780)          apps/worker (Node, pipeline)    │
│  ┌───────────────────────────────┐              ┌───────────────────────────┐   │
│  │ UI Studio (doc 14)            │   HTTP/WS    │ Orchestrateur de livre    │   │
│  │ - Bibliothèque, Wizard,       │◄────────────►│ - machine à états (doc 6) │   │
│  │   Suivi temps réel, Éditeurs, │              │ - jobs BullMQ             │   │
│  │   Studio couverture, Exports  │              │ - ateliers (docs 7-13)    │   │
│  └──────────────┬────────────────┘              └─────────────┬─────────────┘   │
│                 │                                              │                │
│        ┌────────▼───────────┐   ┌────────────┐   ┌────────────▼────────────┐   │
│        │ packages/db        │   │   Redis    │   │ packages/llm            │   │
│        │ Prisma→PostgreSQL  │   │  (BullMQ)  │   │ Passerelle Claude Max   │   │
│        └────────┬───────────┘   └────────────┘   │ (Agent SDK, doc 05)     │   │
│                 │                                 └────────────┬────────────┘   │
│        ┌────────▼───────────────────────────┐                  │                │
│        │ ~/BookForge/ (système de fichiers) │         Claude (abonnement Max)   │
│        │  /assets  /exports  /backups       │                  │                │
│        └────────────────────────────────────┘   [option] OpenAI Images (clé)    │
└─────────────────────────────────────────────────────────────────────────────────┘
   docker-compose : postgres:16 + redis:7   ·   binaires : epubcheck, ghostscript,
   chromium headless (Playwright, déjà utilisé pour les tests), mmdc (mermaid-cli),
   ffmpeg (module audio V1.1)
```

## 2. Les modules et leurs frontières

| Module | Responsabilité | Ne fait JAMAIS |
|---|---|---|
| `apps/studio` | UI, API routes (tRPC ou route handlers typés), websocket de progression | d'appel LLM direct, d'écriture d'artefacts |
| `apps/worker` | exécution du pipeline, production des artefacts, écriture disque | de rendu UI ; de logique de prompt en dur (tout vient de `packages/prompts`) |
| `packages/db` | schéma Prisma (doc 04), migrations, client typé, seeds | de logique métier |
| `packages/llm` | passerelle unique vers Claude Max : sessions, quotas, retries, mode mock, journalisation | d'accès base directe hors journalisation |
| `packages/prompts` | les 57 gabarits + compilateur de prompts + schémas de sortie (zod) | d'appel réseau |
| `packages/tribunal` | les 17 juges FR/EN + 5 juges fiction, grilles, calcul de convergence | d'écriture du manuscrit |
| `packages/fabrication` | Markdown pivot → EPUB/PDF/couverture, validations | d'appel LLM |
| `packages/shared` | types du domaine, machine à états, constantes, balises du pivot | tout le reste |

Règle de dépendance : `studio` et `worker` dépendent des packages ; les packages ne dépendent jamais des apps ; `prompts`, `tribunal`, `fabrication` dépendent de `shared` et (pour tribunal) de `llm` par interface injectée — jamais l'inverse.

## 3. Communication UI ↔ worker

- La vérité vit en base : le worker écrit l'état, l'UI lit l'état. Pas d'état en mémoire partagée.
- Progression temps réel : le worker publie des événements (Redis pub/sub) et héberge lui-même le **serveur WebSocket sur le port 4781** (Next.js App Router ne peut pas héberger de serveur ws) ; le navigateur s'y connecte directement (`ws://localhost:4781`), le studio ne fait que servir l'UI. Décision ferme — pas de serveur custom Next.
- Toute commande UI (lancer, mettre en pause, régénérer un chapitre, valider un checkpoint) = une ligne dans `CommandQueue` en base + un job BullMQ ; l'UI n'attend jamais une réponse longue en HTTP.

## 4. Système de fichiers `~/BookForge/`

```
~/BookForge/
  config.json            # chemins, préférences globales (jamais de secrets)
  secrets/               # jeton Claude, clé OpenAI éventuelle — chmod 600 (doc 18)
  assets/<bookId>/       # images sources, fonds de couverture, SVG schémas
  exports/<bookId>/<edition>/   # kit-kdp/ : epub, pdf, couvertures, métadonnées, rapport qualité
                                # paquet-web/ : jaquettes web, textes, extraits, metadonnees.json (doc 13 §3 bis)
  backups/               # dumps quotidiens (doc 18)
  logs/
```

Les chemins absolus ne sont JAMAIS en dur dans le code : tout passe par `packages/shared/paths.ts` qui lit `config.json`.

## 5. Démarrage et cycle de vie

- `pnpm bookforge up` : docker compose up, migrations Prisma, démarrage worker + studio, ouverture du navigateur. Une commande, tout tourne.
- `pnpm bookforge doctor` : vérifie TOUT (docker, binaires epubcheck/ghostscript/mmdc/chromium, session Claude valide, espace disque, base joignable) et affiche un tableau vert/rouge — c'est l'outil anti-frustration n°1.
- Arrêt brutal toléré par conception : au redémarrage, le worker relit les états en base et reprend (doc 06 §5).
