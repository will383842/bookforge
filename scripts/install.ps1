# BookForge — installation locale sous Windows (miroir de scripts/install.sh, cf. D-004).
# IDEMPOTENT : relançable sans effet de bord.
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

function Step($message) { Write-Host "`n-- $message" -ForegroundColor White }
function Warn($message) { Write-Host "  ATT   $message" -ForegroundColor Yellow }
function Fail($message) { Write-Host "  ECHEC $message" -ForegroundColor Red; exit 1 }

Step "Prerequis de base"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node >= 20 requis (docs/03 §2)." }
$nodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($nodeMajor -lt 20) { Fail "Node $nodeMajor detecte, >= 20 requis." }
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) { Fail "pnpm >= 9 requis : npm install -g pnpm@latest" }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Fail "Docker requis (ADR-4)." }
Write-Host "  OK    node $(node -v), pnpm $(pnpm -v), docker present"

Step "Dependances du monorepo (pnpm install)"
pnpm install

Step "Binaires externes (.tools/)"
node scripts/install-tools.mjs
if ($LASTEXITCODE -ne 0) { Warn "Certains binaires n'ont pas pu etre installes - voir bookforge doctor." }

Step "Services docker (postgres + redis)"
docker info *> $null
if ($?) { docker compose up -d --wait } else { Warn "Demon Docker injoignable : demarrez Docker Desktop puis relancez." }

Step "Base de donnees (migrations + seeds)"
if (Test-Path "packages/db/prisma/schema.prisma") {
  pnpm --filter @bookforge/db run migrate:deploy
  pnpm --filter @bookforge/db run seed
} else {
  Warn "packages/db pas encore present (arrive au lot 1) - migrations ignorees."
}

Step "Etat du systeme"
pnpm bookforge doctor
if ($LASTEXITCODE -ne 0) { Warn "Le doctor signale des points a corriger (voir ci-dessus)." }

Write-Host "`n  Installation terminee." -ForegroundColor Green
Write-Host "  Lancer l'outil : pnpm bookforge up`n"
