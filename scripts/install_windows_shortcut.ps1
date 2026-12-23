<#
.SYNOPSIS
    Instala os atalhos do Minhas Finanças na Área de Trabalho e no Menu Iniciar do Windows.
.DESCRIPTION
    Cria "Minhas Finanças.lnk" na Área de Trabalho e em
    %APPDATA%\Microsoft\Windows\Start Menu\Programs apontando para
    scripts\launch_desktop.bat com WindowStyle = 7 (sem janela preta de console).
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = (Resolve-Path (Join-Path $ScriptDir '..')).Path
$LaunchScript = Join-Path $ProjectDir 'scripts\launch_desktop.bat'
$IconFile = Join-Path $ProjectDir 'assets\minhas-financas.ico'

if (-not (Test-Path -LiteralPath $LaunchScript -PathType Leaf)) {
    Write-Error "Script de lançamento não encontrado em: $LaunchScript"
    exit 1
}

$DesktopDir = [Environment]::GetFolderPath('Desktop')
$StartMenuProgramsDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'

if (-not (Test-Path -LiteralPath $StartMenuProgramsDir -PathType Container)) {
    New-Item -ItemType Directory -Path $StartMenuProgramsDir -Force | Out-Null
}

$ShortcutName = 'Minhas Finanças.lnk'
$Targets = @(
    (Join-Path $DesktopDir $ShortcutName),
    (Join-Path $StartMenuProgramsDir $ShortcutName)
)

$WshShell = New-Object -ComObject WScript.Shell

foreach ($ShortcutPath in $Targets) {
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = $LaunchScript
    $Shortcut.WorkingDirectory = $ProjectDir
    $Shortcut.Description = 'Minhas Finanças — Controle financeiro pessoal local-first'
    $Shortcut.WindowStyle = 7

    if (Test-Path -LiteralPath $IconFile -PathType Leaf) {
        $Shortcut.IconLocation = "$IconFile,0"
    }

    $Shortcut.Save()
    Write-Host "Atalho criado com sucesso: $ShortcutPath"
}

Write-Host ''
Write-Host "Launcher configurado: $LaunchScript"
Write-Host 'Você já pode abrir o Minhas Finanças pela Área de Trabalho ou Menu Iniciar.'
