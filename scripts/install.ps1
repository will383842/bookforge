# BookForge — installation locale sous Windows (miroir de scripts/install.sh, cf. D-004).
# IDEMPOTENT : relançable sans effet de bord. Même ordre que docs/03 §3 :
#   1. Prerequis  2. docker compose up -d  3. deps + migrations + seeds
#   4. Binaires   5. doctor puis bookforge up
$ErrorActionPreference = "Continue"

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

$script:Failures = 0

function Step($m) { Write-Host "`n-- $m" -ForegroundColor White }
function Ok($m) { Write-Host "  OK     $m" -ForegroundColor Green }
function Warn($m) { Write-Host "  ATT    $m" -ForegroundColor Yellow }
function Fail($m) { Write-Host "  ECHEC  $m" -ForegroundColor Red; $script:Failures++ }
function Abort($m) { Write-Host "  ECHEC  $m" -ForegroundColor Red; exit 1 }

# ------------------------------------------------------------- 1. Prerequis
Step "1/5 - Prerequis"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Abort "Node >= 20 requis (docs/03 §2)." }
$nodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($nodeMajor -lt 20) { Abort "Node $nodeMajor detecte, >= 20 requis (docs/03 §2)." }
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) { Abort "pnpm >= 9 requis : npm install -g pnpm@latest" }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Abort "Docker requis (ADR-4)." }
if (-not (Get-Command java -ErrorAction SilentlyContinue)) { Warn "Java absent : epubcheck ne pourra pas tourner (docs/13)." }
Ok "node $(node -v), pnpm $(pnpm -v), docker present"

# --------------------------------------------------------- 2. Services docker
Step "2/5 - Services docker (postgres 16 + redis 7)"
docker info *> $null
if ($LASTEXITCODE -eq 0) {
  docker compose up -d --wait
  if ($LASTEXITCODE -eq 0) { Ok "postgres et redis demarres et sains" }
  else { Fail "docker compose n'a pas pu demarrer les services (port deja pris ?)" }
} else {
  Fail "demon Docker injoignable : demarrez Docker Desktop puis relancez ce script."
}

# ----------------------------------------- 3. Dependances, migrations, seeds
Step "3/5 - Dependances, migrations, seeds"
pnpm install
if ($LASTEXITCODE -ne 0) { Abort "pnpm install a echoue - rien ne peut fonctionner sans les dependances." }
Ok "dependances installees"

if (Test-Path "packages/db/prisma/schema.prisma") {
  pnpm --filter @bookforge/db run generate | Out-Null
  if ($LASTEXITCODE -eq 0) { Ok "client Prisma genere" } else { Fail "generation du client Prisma en echec" }
  pnpm --filter @bookforge/db run migrate:deploy
  if ($LASTEXITCODE -eq 0) { Ok "migrations appliquees" } else { Fail "migrations en echec (base joignable ?)" }
} else {
  Warn "schema Prisma pas encore present (arrive au lot 1) - migrations ignorees."
}

if (Test-Path "packages/db/src/seed-cli.ts") {
  pnpm --filter @bookforge/db run seed
  if ($LASTEXITCODE -eq 0) { Ok "seeds appliques (idempotents)" } else { Fail "seeds en echec" }
} else {
  Warn "seeds pas encore presents (arrivent au lot 1) - etape ignoree."
}

# -------------------------------------------------------- 4. Binaires externes
Step "4/5 - Binaires externes"
node scripts/install-tools.mjs
if ($LASTEXITCODE -eq 0) { Ok "binaires en place" } else { Warn "certains binaires manquent - voir le doctor ci-dessous." }

# ------------------------------------------------------ 5. Etat puis demarrage
Step "5/5 - Etat du systeme puis demarrage"
pnpm bookforge doctor
if ($LASTEXITCODE -ne 0) { Warn "le doctor signale des points a corriger (voir ci-dessus)." }

if ($env:BOOKFORGE_INSTALL_NO_START -eq "1") {
  Warn "demarrage ignore (BOOKFORGE_INSTALL_NO_START=1)."
} else {
  pnpm bookforge up
  if ($LASTEXITCODE -ne 0) { Fail "le demarrage est incomplet." }
}

if ($script:Failures -gt 0) {
  Write-Host "`n  Installation terminee avec $($script:Failures) probleme(s)." -ForegroundColor Red
  exit 1
}
Write-Host "`n  Installation terminee." -ForegroundColor Green
Write-Host "  L'outil tourne : http://localhost:4780`n"
