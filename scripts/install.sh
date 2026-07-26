#!/usr/bin/env bash
# BookForge — installation locale. IDEMPOTENT : relançable sans effet de bord.
#
# Ordre imposé par docs/03 §3 :
#   1. Vérification des prérequis (doctor)
#   2. docker compose up -d (postgres + redis, volumes persistants locaux)
#   3. pnpm install ; prisma migrate deploy ; prisma db seed
#   4. Téléchargement/contrôle des binaires (epubcheck, ghostscript, mmdc, Playwright)
#   5. pnpm bookforge up
#
# Le doctor complet a besoin des dépendances installées : l'étape 1 fait donc les
# vérifications qui ne dépendent de rien (node, pnpm, docker), et le doctor complet est
# rejoué à l'étape 5, avant le démarrage (cf. DECISIONS.md D-008).
#
# Aucune étape ne fait échouer le script en silence : ce qui échoue est signalé, et le
# doctor final dit la vérité sur l'état du système.
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

FAILURES=0

step() { printf '\n\033[1m── %s\033[0m\n' "$1"; }
ok() { printf '  \033[32mOK\033[0m     %s\n' "$1"; }
warn() { printf '  \033[33mATT\033[0m    %s\n' "$1"; }
fail() { printf '  \033[31mÉCHEC\033[0m  %s\n' "$1"; FAILURES=$((FAILURES + 1)); }
abort() { printf '  \033[31mÉCHEC\033[0m  %s\n' "$1"; exit 1; }

# ------------------------------------------------- 1. Vérification des prérequis
step "1/5 — Prérequis"
command -v node >/dev/null 2>&1 || abort "Node ≥ 20 requis (docs/03 §2)."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || abort "Node ${NODE_MAJOR} détecté, ≥ 20 requis (docs/03 §2)."
command -v pnpm >/dev/null 2>&1 || abort "pnpm ≥ 9 requis : npm install -g pnpm@latest"
command -v docker >/dev/null 2>&1 || abort "Docker requis (ADR-4)."
command -v java >/dev/null 2>&1 || warn "Java absent : epubcheck ne pourra pas tourner (docs/13)."
ok "node $(node -v), pnpm $(pnpm -v), docker présent"

# --------------------------------------------------------- 2. Services docker
step "2/5 — Services docker (postgres 16 + redis 7)"
if docker info >/dev/null 2>&1; then
  if docker compose up -d --wait; then
    ok "postgres et redis démarrés et sains"
  else
    fail "docker compose n'a pas pu démarrer les services (port déjà pris ?)"
  fi
else
  fail "démon Docker injoignable : démarrez Docker Desktop puis relancez ce script."
fi

# ------------------------------------------- 3. Dépendances, migrations, seeds
step "3/5 — Dépendances, migrations, seeds"
if pnpm install --frozen-lockfile 2>/dev/null || pnpm install; then
  ok "dépendances installées"
else
  abort "pnpm install a échoué — rien ne peut fonctionner sans les dépendances."
fi

# Chaque sous-étape est conditionnée par le fichier qu'elle exige RÉELLEMENT : pendant
# l'autopilot, `packages/db` se remplit progressivement, et une étape ne doit jamais
# échouer parce qu'un lot ultérieur n'est pas encore écrit.
if [ -f packages/db/prisma/schema.prisma ]; then
  if pnpm --filter @bookforge/db run generate >/dev/null 2>&1; then
    ok "client Prisma généré"
  else
    fail "génération du client Prisma en échec"
  fi
  if pnpm --filter @bookforge/db run migrate:deploy; then
    ok "migrations appliquées"
  else
    fail "migrations en échec (la base est-elle joignable ?)"
  fi
else
  warn "schéma Prisma pas encore présent (arrive au lot 1) — migrations ignorées."
fi

if [ -f packages/db/src/seed-cli.ts ]; then
  if pnpm --filter @bookforge/db run seed; then
    ok "seeds appliqués (idempotents)"
  else
    fail "seeds en échec"
  fi
else
  warn "seeds pas encore présents (arrivent au lot 1) — étape ignorée."
fi

# ------------------------------------------------------ 4. Binaires externes
step "4/5 — Binaires externes"
if node scripts/install-tools.mjs; then
  ok "binaires en place"
else
  warn "certains binaires manquent — le doctor ci-dessous précise lesquels."
fi

# ----------------------------------------------------- 5. Démarrage complet
step "5/5 — État du système puis démarrage"
pnpm bookforge doctor || warn "le doctor signale des points à corriger (voir ci-dessus)."

if [ "${BOOKFORGE_INSTALL_NO_START:-}" = "1" ]; then
  warn "démarrage ignoré (BOOKFORGE_INSTALL_NO_START=1)."
else
  pnpm bookforge up || fail "le démarrage est incomplet."
fi

if [ "$FAILURES" -gt 0 ]; then
  printf '\n\033[31m  Installation terminée avec %s problème(s).\033[0m Relancer après correction.\n\n' "$FAILURES"
  exit 1
fi
printf '\n\033[32m  Installation terminée.\033[0m L'"'"'outil tourne : http://localhost:4780\n\n'
