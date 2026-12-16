
$ErrorActionPreference = "Stop"

$Server = "administrador@192.168.1.8"
$BackupDir = "/home/administrador/backups/control-deck"
$RemoteScript = "/tmp/masinguilla-restore.sh"
$Project = "/home/administrador/Masinguilla-Control-Deck"
$Service = "masinguilla-control-deck"

Write-Host "`nBUSCANDO COPIAS DE SEGURIDAD..." -ForegroundColor Cyan

$Backups = @(ssh $Server "find $BackupDir -maxdepth 1 -type f -name 'control-deck-*.tar.gz' -printf '%f\n' | sort -r")

if ($LASTEXITCODE -ne 0 -or $Backups.Count -eq 0) {
    throw "No se encontraron copias de seguridad."
}

Write-Host "`nCOPIAS DISPONIBLES:" -ForegroundColor Green

for ($i = 0; $i -lt $Backups.Count; $i++) {
    Write-Host "[$($i + 1)] $($Backups[$i])"
}

$Choice = Read-Host "`nNumero de la copia que deseas restaurar"

if ($Choice -notmatch '^\d+$' -or [int]$Choice -lt 1 -or [int]$Choice -gt $Backups.Count) {
    throw "Seleccion no valida."
}

$Selected = $Backups[[int]$Choice - 1].Trim()

if ($Selected -notmatch '^control-deck-\d{8}-\d{6}\.tar\.gz$') {
    throw "Nombre de copia no valido."
}

Write-Host "`nVas a restaurar: $Selected" -ForegroundColor Yellow
$Confirm = Read-Host "Esto reemplazara los archivos del proyecto. Continuar? (S/N)"

if ($Confirm -notmatch '^[sS]$') {
    Write-Host "Restauracion cancelada."
    exit 0
}

$RemoteBash = @'
#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT="/home/administrador/Masinguilla-Control-Deck"
BACKUP_DIR="/home/administrador/backups/control-deck"
BACKUP="$BACKUP_DIR/__BACKUP_NAME__"
SERVICE="masinguilla-control-deck"

STAMP=$(date +%Y%m%d-%H%M%S)
PRE_BACKUP="$BACKUP_DIR/control-deck-antes-restaurar-$STAMP.tar.gz"
STAGE=$(mktemp -d /tmp/control-deck-restore.XXXXXX)
RESTORE_STARTED=0

cleanup() {
    STATUS=$?
    trap - EXIT

    if [[ $STATUS -ne 0 && $RESTORE_STARTED -eq 1 ]]; then
        echo "ERROR: intentando recuperar el estado anterior..."
        ROLLBACK_STAGE=$(mktemp -d /tmp/control-deck-rollback.XXXXXX)
        tar -xzf "$PRE_BACKUP" -C "$ROLLBACK_STAGE" --no-same-owner

        rsync -a --delete \
            --exclude='.env' \
            --exclude='.env.*' \
            --exclude='.venv/' \
            --exclude='*.db' \
            --exclude='*.sqlite' \
            --exclude='*.sqlite3' \
            --exclude='__pycache__/' \
            --exclude='*.pyc' \
            --exclude='.git/' \
            --exclude='backups/' \
            "$ROLLBACK_STAGE/" "$PROJECT/"

        systemctl restart "$SERVICE" || true
        rm -rf "$ROLLBACK_STAGE"
        echo "Se intento recuperar el estado anterior."
        echo "Copia de seguridad: $PRE_BACKUP"
    fi

    rm -rf "$STAGE"
    exit "$STATUS"
}
trap cleanup EXIT

test -f "$BACKUP"
test -d "$PROJECT"

echo "Creando copia del estado actual..."
tar -czf "$PRE_BACKUP" \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='.venv' \
    --exclude='*.db' \
    --exclude='*.sqlite' \
    --exclude='*.sqlite3' \
    --exclude='__pycache__' \
    --exclude='*.pyc' \
    --exclude='.git' \
    --exclude='backups' \
    -C "$PROJECT" .

echo "Preparando archivos de la version seleccionada..."
tar -xzf "$BACKUP" -C "$STAGE" --no-same-owner

echo "Restaurando archivos del proyecto..."
RESTORE_STARTED=1

rsync -a --delete \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='.venv/' \
    --exclude='*.db' \
    --exclude='*.sqlite' \
    --exclude='*.sqlite3' \
    --exclude='__pycache__/' \
    --exclude='*.pyc' \
    --exclude='.git/' \
    --exclude='backups/' \
    "$STAGE/" "$PROJECT/"

echo "Reiniciando servicio..."
systemctl restart "$SERVICE"

echo "Comprobando aplicacion..."
for i in $(seq 1 20); do
    if curl -fsS http://127.0.0.1:8001/ >/dev/null; then
        RESTORE_STARTED=0
        echo "RESTAURACION COMPLETADA CORRECTAMENTE."
        echo "Version restaurada: __BACKUP_NAME__"
        echo "Copia previa al proceso: $PRE_BACKUP"
        exit 0
    fi
    sleep 2
done

echo "ERROR: la aplicacion no respondio."
exit 1
'@

$RemoteBash = $RemoteBash.Replace("__BACKUP_NAME__", $Selected)

$LocalScript = Join-Path $env:TEMP "masinguilla-restore.sh"

[System.IO.File]::WriteAllText(
    $LocalScript,
    ($RemoteBash -replace "`r`n", "`n" -replace "`r", "`n"),
    [System.Text.UTF8Encoding]::new($false)
)

try {
    scp $LocalScript "${Server}:/tmp/masinguilla-restore.sh"

    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo transferir el script."
    }

    ssh -tt $Server "sudo bash $RemoteScript"

    if ($LASTEXITCODE -ne 0) {
        throw "La restauracion no termino correctamente."
    }
}
finally {
    Remove-Item $LocalScript -Force -ErrorAction SilentlyContinue
}

Write-Host "`nRESTAURACION FINALIZADA." -ForegroundColor Green
