@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
title TraceLoom - Local Workspace
set "NODE="
for %%F in (node.exe) do set "NODE=%%~$PATH:F"
if not defined NODE goto portable
"%NODE%" -e "process.exit(Number(process.versions.node.split('.')[0])===24?0:1)" 2>nul
if errorlevel 1 goto portable
for %%F in ("%NODE%") do if exist "%%~dpFnode_modules\npm\bin\npm-cli.js" goto launch

:portable
set "NODE=%CD%\.local\node-v24.19.0-win-x64\node.exe"
if exist "%NODE%" goto launch
if /i not "%PROCESSOR_ARCHITECTURE%"=="AMD64" if /i not "%PROCESSOR_ARCHITEW6432%"=="AMD64" goto manual
echo Preparing Node.js 24 for this folder only. No system-wide installation.
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $name='node-v24.19.0-win-x64'; $dest=Join-Path (Get-Location) '.local'; $zip=Join-Path $dest ($name+'.zip'); [void][IO.Directory]::CreateDirectory($dest); $hash='57f71ab3652e797d84acddc79c81cc9ff1c6ddb2a1974cdb83f00fee9bff4c73'; if (!(Test-Path -LiteralPath $zip)) { $tmp=$zip+'.'+[guid]::NewGuid().ToString('N'); Invoke-WebRequest -UseBasicParsing -Uri ('https://nodejs.org/dist/v24.19.0/'+$name+'.zip') -OutFile $tmp -TimeoutSec 240; if ((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne $hash) {throw 'Incorrect Node.js download checksum'}; Move-Item -LiteralPath $tmp -Destination $zip }; if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $hash) {throw 'Unexpected Node.js archive. Check the file in .local.'}; $temp=Join-Path $dest ([guid]::NewGuid().ToString('N').Substring(0,8)); $tar=Join-Path $env:SystemRoot 'System32\tar.exe'; if(Test-Path -LiteralPath $tar){[void][IO.Directory]::CreateDirectory($temp); & $tar -xf $zip -C $temp; if($LASTEXITCODE){throw 'Node.js extraction failed'}} else {Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($zip,$temp)}; if(Test-Path -LiteralPath (Join-Path $dest $name)){throw 'Node runtime folder already exists. Check .local.'}; Move-Item -LiteralPath (Join-Path $temp $name) -Destination $dest"
if errorlevel 1 goto manual
:launch
"%NODE%" "scripts\launch.mjs"
if errorlevel 1 goto fail
popd
exit /b 0
:manual
echo Node.js 24 is required. Please check your internet connection or install Node.js 24 with npm.
:fail
echo See README.zh-CN.md or README.md for help.
if not defined TRACELOOM_NO_OPEN pause
popd
exit /b 1
