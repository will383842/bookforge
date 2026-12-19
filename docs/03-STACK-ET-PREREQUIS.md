# 03 — Stack, prérequis, installation

## 1. Stack figée (versions plancher, à verrouiller au lot 0)

| Domaine | Choix |
|---|---|
| Langage | TypeScript 5.x, mode `strict`, ESM partout |
| Monorepo | pnpm workspaces + Turborepo |
| UI | Next.js 15 (App Router) + React + Tailwind CSS 4 + shadcn/ui + lucide-react ; framer-motion pour les micro-animations |
| API interne | tRPC (typage bout en bout UI↔serveur) + zod pour tous les schémas |
| Temps réel | WebSocket (ws) alimenté par Redis pub/sub |
| Base | PostgreSQL 16 + Prisma ORM (migrations versionnées) |
| Jobs | BullMQ + Redis 7 |
| LLM | `@anthropic-ai/claude-agent-sdk` (abonnement Max — doc 05) |
| Rendu schémas | @mermaid-js/mermaid-cli (mmdc) → SVG → PNG via sharp |
| Graphiques | Chart.js rendu via Chromium headless (Playwright) → PNG haute résolution |
| Images IA (option) | API OpenAI Images si clé fournie (ADR-3) |
| Fabrication | générateur EPUB 3 maison (doc 13 — pas de pandoc) ; epubcheck (java) ; PDF print via Chromium headless + post-traitement Ghostscript |
| Audio (V1.1) | ffmpeg + moteur TTS branché par interface |
| Tests | Vitest (unit/intégration), Playwright (e2e UI), epubcheck en test de fabrication |
| Qualité code | ESLint + Prettier + tsc --noEmit dans le gate de chaque lot |

## 2. Prérequis machine (vérifiés par `bookforge doctor`)

- Node ≥ 20, pnpm ≥ 9, Docker Desktop (ou docker + compose), Java ≥ 11 (epubcheck), ~10 Go disque libres.
- **Claude Code installé et connecté à votre compte Max** (`claude login` déjà fait) — la passerelle réutilise cette authentification (doc 05 §2).
- Facultatif : clé OpenAI (couvertures IA), sinon modes import/SVG (ADR-3).

## 3. Installation (script `scripts/install.sh`, idempotent)

1. Vérification des prérequis (doctor).
2. `docker compose up -d` (postgres + redis avec volumes persistants locaux).
3. `pnpm install` ; `prisma migrate deploy` ; `prisma db seed` (seeds : 9 moules, grilles des juges — 44 définitions : (17 juges + 5 juges fiction) × 2 langues —, 5 profils de narration de démonstration, 1 persona d'exemple, gabarits des 57 prompts).
4. Téléchargement/contrôle des binaires (epubcheck, ghostscript, mmdc, navigateur Playwright).
5. `pnpm bookforge up` → l'UI s'ouvre, l'écran d'accueil affiche l'état système.

## 4. Configuration

- `~/BookForge/config.json` : chemins, langue UI, préférences par défaut (moule, public, formats), plafonds (temps max par livre, boucles max par chapitre).
- `~/BookForge/secrets/` : jeton Claude (géré par le CLI Claude), clé OpenAI éventuelle. Jamais dans le repo, jamais en base, jamais loggés (doc 18).
- Tout paramètre a une valeur par défaut raisonnable : l'outil marche « out of the box » après install.
