#!/usr/bin/env bash
# Contrôle complet rejouable hors GitHub Actions (DECISIONS D-202).
#
# Rejoue, dans une machine ordinaire, ce que fait .github/workflows/gate.yml en passage
# complet : mêmes versions, mêmes ports, mêmes identifiants PUBLICS de test, `pnpm gate`
# sans rien sauter, puis LA MÊME garde « tests d'intégration réellement joués ».
# Ce n'est pas un allègement : si un outil manque, l'étape échoue et le script sort en erreur.
#
# Usage : bash scripts/gate-en-routine.sh        (depuis n'importe où ; rejouable)
# Aucun secret, aucun appel payant. Ne lance aucun workflow GitHub.
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"
DEBUT=$(date +%s)
WORKFLOW=".github/workflows/gate.yml"

# Valeurs PUBLIQUES, identiques à .env.example / gate.yml / docker-compose.yml.
export DATABASE_URL="postgresql://bookforge:bookforge@localhost:5433/bookforge?schema=public"
export TEST_DATABASE_URL="postgresql://bookforge:bookforge@localhost:5433/bookforge_test?schema=public"
export REDIS_URL="redis://localhost:6380"
# Hors du dépôt : l'arbre reste propre, et des rapports périmés ne peuvent pas servir de preuve.
export GATE_RAPPORTS="${GATE_RAPPORTS:-${TMPDIR:-/var/tmp}/bookforge-rapports-gate}"
PG_DIR="${GATE_PG_DIR:-/var/tmp/bookforge-gate-pg}"
REDIS_DIR="${GATE_REDIS_DIR:-/var/tmp/bookforge-gate-redis}"
export CI=1

NOMS=(); ETATS=(); DUREES=()
BLOQUE=0   # 1 = un prérequis a échoué : le gate ne prouverait rien, on ne le lance pas.
ECHEC=0

log() { printf '\n\033[1m── %s\033[0m\n' "$*"; }
enreg() { NOMS+=("$1"); ETATS+=("$2"); DUREES+=("$3"); [ "$2" = "OK" ] || ECHEC=1; }

# etape "nom" fonction_ou_commande... : exécute, chronomètre, enregistre.
etape() {
  local nom="$1"; shift
  log "$nom"
  local t0; t0=$(date +%s)
  if "$@"; then enreg "$nom" OK $(( $(date +%s) - t0 )); return 0; fi
  enreg "$nom" ÉCHEC $(( $(date +%s) - t0 )); return 1
}
prerequis() { etape "$@" || BLOQUE=1; }
saute() { log "$1"; echo "NON EXÉCUTÉE : $2"; enreg "$1" "NON EXÉCUTÉE" 0; }

en_postgres() { # exécute une commande sous l'utilisateur postgres (ou soi-même s'il l'est déjà)
  if [ "$(id -un)" = postgres ]; then "$@"; elif [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else sudo -u postgres "$@"; fi
}
apt_install() { if [ "$(id -u)" = 0 ]; then apt-get install -y --no-install-recommends "$@"; else sudo apt-get install -y --no-install-recommends "$@"; fi; }

# ---------------------------------------------------------------- (1) dépendances
installer_deps() {
  pnpm install --frozen-lockfile && pnpm --filter @bookforge/db run generate
}

# ---------------------------------------------------------------- (2) Postgres + Redis
MODE_SERVICES="?"
services_docker() {
  command -v docker >/dev/null && timeout 20 docker info >/dev/null 2>&1 || return 1
  docker compose up -d --wait
}
services_locaux() {
  # Mêmes versions que docker-compose.yml : postgres 16, redis 7 (paquets apt), mêmes ports.
  if ! ls /usr/lib/postgresql/16/bin/initdb >/dev/null 2>&1; then
    { [ "$(id -u)" = 0 ] && apt-get update; } >/dev/null 2>&1
    apt_install postgresql-16 || return 1
  fi
  command -v redis-server >/dev/null || apt_install redis-server || return 1
  local PGBIN=/usr/lib/postgresql/16/bin
  if ! "$PGBIN/pg_isready" -h 127.0.0.1 -p 5433 >/dev/null 2>&1; then
    if [ ! -f "$PG_DIR/PG_VERSION" ]; then
      mkdir -p "$PG_DIR" && { [ "$(id -u)" = 0 ] && chown postgres:postgres "$PG_DIR"; true; }
      printf 'bookforge' > "$PG_DIR.pw" && chmod 644 "$PG_DIR.pw"
      en_postgres "$PGBIN/initdb" -D "$PG_DIR" -U bookforge --pwfile="$PG_DIR.pw" \
        --auth-host=scram-sha-256 --auth-local=trust >/dev/null || return 1
    fi
    en_postgres "$PGBIN/pg_ctl" -D "$PG_DIR" -l "$PG_DIR/serveur.log" -w \
      -o "-p 5433 -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp" start || return 1
  fi
  export PGPASSWORD=bookforge
  psql -h 127.0.0.1 -p 5433 -U bookforge -d postgres -tAc "select 1 from pg_database where datname='bookforge'" | grep -q 1 \
    || psql -h 127.0.0.1 -p 5433 -U bookforge -d postgres -c "create database bookforge" || return 1
  if ! redis-cli -p 6380 ping 2>/dev/null | grep -q PONG; then
    mkdir -p "$REDIS_DIR"
    redis-server --port 6380 --bind 127.0.0.1 --appendonly yes --maxmemory-policy noeviction \
      --dir "$REDIS_DIR" --daemonize yes --logfile "$REDIS_DIR/redis.log" >/dev/null || return 1
  fi
}
demarrer_services() {
  if services_docker; then MODE_SERVICES="docker compose"; else MODE_SERVICES="paquets locaux (Docker inutilisable)"; services_locaux; fi
}
garde_services() {
  export PGPASSWORD=bookforge
  pg_isready -h 127.0.0.1 -p 5433 -U bookforge -d bookforge || { echo "Postgres ne répond pas : le gate ne prouverait rien."; return 1; }
  psql -h 127.0.0.1 -p 5433 -U bookforge -d bookforge -tAc "select 1" | grep -q 1 || { echo "Postgres refuse les identifiants de test."; return 1; }
  local rep; rep="$(redis-cli -p 6380 ping | tr -d '\r')"
  [ "$rep" = PONG ] || { echo "Redis ne répond pas (réponse : '$rep')."; return 1; }
  [ "$(redis-cli -p 6380 config get maxmemory-policy | tail -1)" = noeviction ] || { echo "Redis n'est pas en noeviction."; return 1; }
  echo "Postgres et Redis répondent ($MODE_SERVICES)."
}

# ---------------------------------------------------------------- (3) outils
installer_java() {
  if java -version >/dev/null 2>&1; then return 0; fi
  { [ "$(id -u)" = 0 ] && apt-get update; } >/dev/null 2>&1
  apt_install openjdk-17-jre-headless && java -version >/dev/null 2>&1
}

# ---------------------------------------------------------------- (5) garde — LUE dans gate.yml
# On extrait du workflow le script de la garde (entre <<'JS' et JS) et on l'exécute tel quel :
# la liste `exigences` n'est copiée nulle part, elle reste celle de gate.yml.
garde_integration() {
  local js; js="$(mktemp)"
  awk '
    /node --input-type=module <<.JS./ { dedans=1; next }
    dedans && /^[[:space:]]*JS[[:space:]]*$/ { exit }
    dedans { sub(/^          /, ""); print }
  ' "$WORKFLOW" > "$js"
  if ! grep -q 'const exigences' "$js"; then echo "Garde introuvable dans $WORKFLOW."; rm -f "$js"; return 1; fi
  local n; n=$(grep -c '^\s*\["' "$js"); echo "Garde lue dans $WORKFLOW ($n exigences)."
  node --input-type=module < "$js"; local rc=$?
  rm -f "$js"; return $rc
}

recapitulatif() {
  local fin; fin=$(date +%s)
  local sha propre="PROPRE"
  sha="$(git rev-parse HEAD)"
  [ -z "$(git status --porcelain)" ] || propre="SALE ($(git status --porcelain | wc -l) fichier(s) modifié(s)/non suivi(s))"
  echo; echo "════════ RÉCAPITULATIF gate-en-routine ════════"
  echo "SHA testé        : $sha ($(git rev-parse --abbrev-ref HEAD))"
  echo "Arbre au début   : ${ARBRE_DEBUT}"
  echo "Arbre à la fin   : $propre"
  echo "Services         : $MODE_SERVICES"
  echo "Versions         : node $(node -v) · pnpm $(pnpm -v 2>/dev/null) · $(java -version 2>&1 | grep -m1 version | sed 's/.*version/java/') · postgres $(psql -h 127.0.0.1 -p 5433 -U bookforge -d bookforge -tAc 'show server_version' 2>/dev/null || echo '?') · redis $(redis-server --version | sed -E 's/.*v=([0-9.]+).*/\1/') · playwright $(pnpm exec playwright --version 2>/dev/null | tr -d '\n' || echo '?') · epubcheck $(ls .tools/epubcheck 2>/dev/null | grep -m1 -E '^epubcheck.*jar$' || echo '?')"
  local i
  for i in "${!NOMS[@]}"; do printf '  %-14s %-52s %5ss\n' "${ETATS[$i]}" "${NOMS[$i]}" "${DUREES[$i]}"; done
  echo "Durée totale     : $(( fin - DEBUT )) s"
  if [ "$ECHEC" = 0 ] && [ "${#NOMS[@]}" -ge 9 ]; then echo "RÉSULTAT : VERT"; else echo "RÉSULTAT : ROUGE"; ECHEC=1; fi
}

ARBRE_DEBUT="PROPRE"
[ -z "$(git status --porcelain)" ] || ARBRE_DEBUT="SALE ($(git status --porcelain | wc -l) fichier(s))"
rm -rf "$GATE_RAPPORTS"; mkdir -p "$GATE_RAPPORTS"

prerequis "1. dépendances + client Prisma"            installer_deps
if [ "$BLOQUE" = 0 ]; then prerequis "2. Postgres + Redis démarrés"  demarrer_services; else saute "2. Postgres + Redis démarrés" "prérequis en échec"; fi
if [ "$BLOQUE" = 0 ]; then prerequis "2b. garde : Postgres et Redis répondent" garde_services; else saute "2b. garde : Postgres et Redis répondent" "prérequis en échec"; fi
if [ "$BLOQUE" = 0 ]; then prerequis "3a. Java"                         installer_java; else saute "3a. Java" "prérequis en échec"; fi
if [ "$BLOQUE" = 0 ]; then prerequis "3b. outils (install-tools.mjs)"   node scripts/install-tools.mjs; else saute "3b. outils (install-tools.mjs)" "prérequis en échec"; fi
if [ "$BLOQUE" = 0 ]; then prerequis "3c. Chromium Playwright"          pnpm exec playwright install --with-deps chromium; else saute "3c. Chromium Playwright" "prérequis en échec"; fi
if [ "$BLOQUE" = 0 ]; then etape "4. pnpm gate (complet, rien sauté)"   pnpm gate; else saute "4. pnpm gate (complet, rien sauté)" "prérequis en échec"; fi
if [ "$BLOQUE" = 0 ]; then etape "5. garde : intégration jouée, aucun ignoré" garde_integration; else saute "5. garde : intégration jouée, aucun ignoré" "prérequis en échec"; fi

recapitulatif
exit "$ECHEC"
