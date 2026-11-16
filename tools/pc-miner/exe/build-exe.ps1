# Builds TalonHive-PC-Miner.exe (Windows) with Node's single executable application feature:
#   1. node packs launcher.cjs + the miner + the Bee Engine SDK into sea-prep.blob
#   2. a copy of this machine's node.exe becomes TalonHive-PC-Miner.exe
#   3. postject (the official Node.js injector) writes the blob into it
# Run from this folder:   powershell -ExecutionPolicy Bypass -File build-exe.ps1 [-Name TalonHive-PC-Miner-v2.exe]
# Output: dist\TalonHive-PC-Miner.exe and dist\SHA256SUMS.txt. The exe is unsigned, so Windows SmartScreen may warn.
param([string]$Name = "TalonHive-PC-Miner.exe")   # another name if the current exe is running (Windows locks it)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$node = (Get-Command node).Source
Write-Host "node: $node ($(node --version))"

node --experimental-sea-config sea-config.json
if ($LASTEXITCODE -ne 0) { throw "blob step failed" }

New-Item -ItemType Directory -Force dist | Out-Null
$exe = Join-Path $PSScriptRoot "dist\$Name"
Copy-Item $node $exe -Force

# The copied node.exe carries Node's signature; injecting makes it invalid. Windows runs unsigned exes after a
# SmartScreen warning, so removing it is optional (signtool from the Windows SDK, if present).
$signtool = Get-Command signtool -ErrorAction SilentlyContinue
if ($signtool) { & $signtool.Source remove /s $exe | Out-Null }

npx --yes postject@1.0.0-alpha.6 $exe NODE_SEA_BLOB sea-prep.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2
if ($LASTEXITCODE -ne 0) { throw "postject failed" }

Remove-Item sea-prep.blob
$sum = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()
"$sum  $Name" | Add-Content -Encoding ascii dist\SHA256SUMS.txt
Write-Host "built $exe"
Write-Host "sha256 $sum"
