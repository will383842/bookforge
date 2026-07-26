#!/usr/bin/env bash
# BookForge — installation locale (docs/03 §3). IDEMPOTENT : relançable sans effet de bord.
#
# 1. Vérification des prérequis (doctor)
# 2. docker compose up -d (postgres + redis, volumes persistants)
# 3. pnpm install ; prisma migrate deploy ; prisma db seed
# 4. Téléchargement/contrôle des binaires (epubcheck, ghostscript, mmdc, Playwright)
# 5. pnpm bookforge up
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

step() { printf '\n\033[1m── %s\033[0m\n' "$1"; }
warn() { printf '\033[33m  ATT  %s\033[0m\n' "$1"; }
fail() { printf '\033[31m  ÉCHEC %s\033[0m\n' "$1"; exit 1; }

# ---------------------------------------------------------------- 0. prérequis durs
step "Prérequis de base"
command -v node >/dev/null 2>&1 || fail "Node ≥ 20 requis (docs/03 §2)."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || fail "Node ${NODE_MAJOR} détecté, ≥ 20 requis."
command -v pnpm >/dev/null 2>&1 || fail "pnpm ≥ 9 requis : npm install -g pnpm@latest"
command -v docker >/dev/null 2>&1 || fail "Docker requis (ADR-4)."
printf '  OK   node %s, pnpm %s, docker présent\n' "$(node -v)" "$(pnpm -v)"

# ------------------------------------------------------------------ 1. dépendances
step "Dépendances du monorepo (pnpm install)"
pnpm install --frozen-lockfile 2>/dev/null || pnpm install

# ----------------------------------------------------------------------- 2. outils
step "Binaires externes (.tools/)"
node scripts/install-tools.mjs || warn "Certains binaires n'ont pas pu être installés — voir bookforge doctor."

# --------------------------------------------------------------------- 3. services
step "Services docker (postgres + redis)"
if docker info >/dev/null 2>&1; then
  docker compose up -d --wait
else
  warn "Démon Docker injoignable : démarrez Docker Desktop puis relancez ce script."
fi

# ------------------------------------------------------------- 4. base de données
step "Base de données (migrations + seeds)"
if [ -f packages/db/prisma/schema.prisma ]; then
  pnpm --filter @bookforge/db run migrate:deploy
  pnpm --filter @bookforge/db run seed
else
  warn "packages/db pas encore présent (arrive au lot 1) — migrations ignorées."
fi

# ------------------------------------------------------------------- 5. état final
step "État du système"
pnpm bookforge doctor || warn "Le doctor signale des points à corriger (voir ci-dessus)."

printf '\n\033[32m  Installation terminée.\033[0m Lancer l'"'"'outil : pnpm bookforge up\n\n'
