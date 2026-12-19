# Enregistre la cle GitHub de la console, chiffree par DPAPI (liee a ce compte Windows).
# Lancer : pnpm --filter @bookforge/studio connexion:github
# La cle se tape ICI, dans ce terminal, jamais dans une page web. Pas d'echo, pas d'argument.
# Fichier en ASCII pur (PowerShell 5.1).
$ErrorActionPreference = 'Stop'

if (-not $env:LOCALAPPDATA) { Write-Host 'LOCALAPPDATA introuvable.'; exit 1 }
$dossier = Join-Path $env:LOCALAPPDATA 'BookForge-Console'
$fichier = Join-Path $dossier 'github.dpapi'

# Jamais dans le depot : la racine de donnees est le dossier du depot lui-meme.
$depot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$cible = [IO.Path]::GetFullPath($fichier)
if ($cible.StartsWith($depot, [StringComparison]::OrdinalIgnoreCase)) {
  Write-Host 'Emplacement refuse : il est dans le depot.'; exit 1
}

Write-Host 'Cle GitHub "fine-grained" : ce seul depot, Actions ecriture, Contents lecture, 90 jours.'
$secret = Read-Host -Prompt 'Colle la cle (rien ne s affiche)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
  $clair = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  $valide = $clair.StartsWith('github_pat_') -and $clair.Length -gt 30
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  $clair = $null
}
if (-not $valide) {
  Write-Host 'Cle refusee : il faut une cle "fine-grained" (prefixe github_pat_). ghp_ et gho_ sont refusees.'
  exit 1
}

New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$chiffre = ConvertFrom-SecureString -SecureString $secret
Set-Content -LiteralPath $fichier -Value $chiffre -Encoding ASCII -NoNewline
& icacls.exe $fichier /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
if ($LASTEXITCODE -ne 0) {
  # Droits non reduits : on ne garde pas une cle lisible par d'autres comptes.
  Remove-Item -LiteralPath $fichier -Force -ErrorAction SilentlyContinue
  Write-Host 'Droits du fichier non appliques : cle NON enregistree. Reessaie.'
  exit 1
}
Write-Host 'Cle enregistree. Teste la connexion depuis la console.'
