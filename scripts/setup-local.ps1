param([switch]$IncludeSearch,[switch]$SearchOnly)
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:OS -ne 'Windows_NT' -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'This optional installer is for Windows x64 only.'
}
$homeDir = Join-Path (Split-Path $PSScriptRoot -Parent) '.local'
New-Item -ItemType Directory -Force -Path $homeDir | Out-Null
$archive = Join-Path $homeDir 'llama-b13801.zip'
$runtime = Join-Path $homeDir 'llama'
$weights = Join-Path $homeDir 'model.gguf'
function Test-TraceLoomFile([string]$FilePath, [string]$Expected) {
    return ((Test-Path -LiteralPath $FilePath -PathType Leaf) -and ((Get-FileHash -LiteralPath $FilePath -Algorithm SHA256).Hash -eq $Expected))
}
function Get-TraceLoomAsset([string]$Uri, [string]$Target, [string]$Expected) {
    if (Test-TraceLoomFile $Target $Expected) { return }
    if (Test-Path -LiteralPath $Target) { throw "Existing file differs from pinned version. Check $Target before retrying." }
    $part = "$Target.partial"
    Write-Host "Downloading $Target"
    Invoke-WebRequest -Uri $Uri -OutFile $part -UseBasicParsing
    if (-not (Test-TraceLoomFile $part $Expected)) { throw "Checksum mismatch for $part" }
    Move-Item -LiteralPath $part -Destination $Target
}
if (-not (Test-Path -LiteralPath (Join-Path $runtime 'llama-server.exe'))) {
    Get-TraceLoomAsset 'https://github.com/ggml-org/llama.cpp/releases/download/b13801/llama-b13801-bin-win-vulkan-x64.zip' $archive '302b14a070213d5d51ffa39feb1ca55e1036f3a86ca02278d364af42b5b481a1'
    Expand-Archive -LiteralPath $archive -DestinationPath $runtime
}
if (-not $SearchOnly) {
Get-TraceLoomAsset 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf' $weights '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
}
if ($IncludeSearch -or $SearchOnly) {
    Get-TraceLoomAsset 'https://huggingface.co/TwinSunsLLC/multilingual-e5-small-gguf/resolve/b6cac9615d4ecce28d7f22539b7322d695fc2886/multilingual-e5-small-q8_0.gguf' (Join-Path $homeDir 'e5.gguf') 'e011debc1208e31bf7b6aebee2d9fc8bd2ca11694a77ed66ac9d0c9d0a877c93'
}
Write-Host 'Local AI is ready. Restart TraceLoom with npm start.'
