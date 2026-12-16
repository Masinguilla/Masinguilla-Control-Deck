
$ErrorActionPreference = "Stop"

# ==========================================
# MASINGUILLA DEPLOY
# Windows -> Ubuntu mediante SSH y SCP
# ==========================================

$Server = "administrador@192.168.1.8"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$RemoteProject = "/home/administrador/Masinguilla-Control-Deck"
$Service = "masinguilla-control-deck"

$ArchiveName = "masinguilla-control-deck-deploy.tar.gz"
$RemoteArchive = "/tmp/$ArchiveName"
$RemoteScript = "/tmp/masinguilla-deploy.sh"
$LocalArchive = Join-Path $env:TEMP $ArchiveName
$LocalRemoteScript = Join-Path $env:TEMP "masinguilla-deploy.sh"

Write-Host ""
Write-Host "======================================" -ForegroundColor Cyan
Write-Host "       MASINGUILLA DEPLOY" -ForegroundColor Cyan
Write-Host "======================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Origen: $ProjectRoot"
Write-Host "Destino: $Server`:$RemoteProject"
Write-Host ""

$Confirm = Read-Host "Â¿Preparar y enviar esta actualizaciÃ³n? (S/N)"

if ($Confirm -notmatch "^[sS]$") {
    Write-Host "OperaciÃ³n cancelada." -ForegroundColor Yellow
    exit 0
}

# Comprobar archivos fundamentales
if (!(Test-Path (Join-Path $ProjectRoot "app\main.py"))) {
    throw "No se encuentra app\main.py. Comprueba la carpeta del proyecto."
}

# Comprobar conexiÃ³n y destino
Write-Host "`nComprobando conexiÃ³n SSH..." -ForegroundColor Cyan

& ssh $Server "test -d '$RemoteProject' && command -v tar && command -v curl"
if ($LASTEXITCODE -ne 0) {
    throw "No se pudo comprobar el servidor o sus herramientas."
}

# Crear paquete excluyendo datos privados y locales
Write-Host "`nPreparando archivos..." -ForegroundColor Cyan

$Exclusions = @(
    "--exclude=.git",
    "--exclude=.venv",
    "--exclude=.env",
    "--exclude=.env.*",
    "--exclude=*.db",
    "--exclude=*.sqlite",
    "--exclude=*.sqlite3",
    "--exclude=__pycache__",
    "--exclude=*.pyc",
    "--exclude=*.bak",
    "--exclude=*.pre-play-fix",
    "--exclude=backup-*",
    "--exclude=deploy"
)

if (Test-Path $LocalArchive) {
    Remove-Item $LocalArchive -Force
}

& tar.exe -czf $LocalArchive -C $ProjectRoot @Exclusions .

if ($LASTEXITCODE -ne 0) {
    throw "No se pudo crear el paquete."
}

Write-Host "Paquete creado correctamente." -ForegroundColor Green

# Script de recepciÃ³n y actualizaciÃ³n en Ubuntu
$RemoteBash = @'
#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT="/home/administrador/Masinguilla-Control-Deck"
SERVICE="masinguilla-control-deck"
ARCHIVE="/tmp/masinguilla-control-deck-deploy.tar.gz"
BACKUP_DIR="/home/administrador/backups/control-deck"

mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP="$BACKUP_DIR/control-deck-$STAMP.tar.gz"
DEPLOY_STARTED=0

rollback() {
    STATUS=$?

    if [[ "$STATUS" -ne 0 && "$DEPLOY_STARTED" -eq 1 ]]; then
        echo "ERROR: iniciando restauraciÃ³n de la copia anterior..."

        if sudo tar -xzf "$BACKUP" -C "$PROJECT" --no-same-owner; then
            sudo systemctl restart "$SERVICE" || true
            echo "RestauraciÃ³n ejecutada. Comprueba el servicio."
        else
            echo "ERROR CRÃTICO: no se pudo restaurar la copia."
        fi
    fi

    rm -f "$ARCHIVE" "$0"
    exit "$STATUS"
}

trap rollback EXIT

echo "Creando copia de seguridad..."
sudo tar -czf "$BACKUP" \
    --exclude='.venv' \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='*.db' \
    --exclude='*.sqlite' \
    --exclude='*.sqlite3' \
    --exclude='__pycache__' \
    --exclude='*.pyc' \
    --exclude='backups' \
    -C "$PROJECT" .

echo "Copia guardada en: $BACKUP"

DEPLOY_STARTED=1

echo "Actualizando archivos..."
sudo tar -xzf "$ARCHIVE" -C "$PROJECT" --no-same-owner

echo "Reiniciando aplicaciÃ³n..."
sudo systemctl restart "$SERVICE"

echo "Comprobando respuesta HTTP..."
OK=0

for i in $(seq 1 20); do
    if curl -fsS http://127.0.0.1:8001/ >/dev/null; then
        OK=1
        break
    fi
    sleep 2
done

if [[ "$OK" -ne 1 ]]; then
    echo "La aplicaciÃ³n no respondiÃ³ correctamente."
    exit 1
fi

echo "DESPLIEGUE COMPLETADO CORRECTAMENTE."
echo "Copia de seguridad: $BACKUP"
'@

[System.IO.File]::WriteAllText(
    $LocalRemoteScript,
    ($RemoteBash -replace "`r`n", "`n" -replace "`r", "`n"),
    [System.Text.Encoding]::ASCII
)

# Enviar paquete y script
Write-Host "`nEnviando archivos al servidor..." -ForegroundColor Cyan

& scp $LocalArchive "${Server}:${RemoteArchive}"
if ($LASTEXITCODE -ne 0) {
    throw "Error al transferir el paquete."
}

& scp $LocalRemoteScript "${Server}:${RemoteScript}"
if ($LASTEXITCODE -ne 0) {
    throw "Error al transferir el script remoto."
}

# Ejecutar despliegue
Write-Host "`nIniciando actualizaciÃ³n en Ubuntu..." -ForegroundColor Cyan
Write-Host "Es posible que Ubuntu solicite tu contraseÃ±a sudo." -ForegroundColor Yellow

& ssh -tt $Server "bash $RemoteScript"

if ($LASTEXITCODE -ne 0) {
    throw "El despliegue fallÃ³. Revisa el mensaje de Ubuntu."
}

Write-Host ''
Write-Host '======================================' -ForegroundColor Green
Write-Host 'ACTUALIZACION FINALIZADA' -ForegroundColor Green
Write-Host 'Prueba Control Deck en http://192.168.1.8:8001'
