# Masinguilla Control Deck en Ubuntu

Esta primera versión está pensada para ejecutarse en el mismo servidor Ubuntu que Docker. La tablet se conecta al panel por la red local.

Antes de instalarla en Ubuntu, guarda y sube a GitHub los cambios de esta versión desde el PC. Si el repositorio ya está clonado en el servidor, actualízalo con git pull.

## Preparar el servidor

En una terminal del servidor:

```bash
sudo apt update
sudo apt install -y python3-venv
cd ~/Masinguilla-Control-Deck
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Si el proyecto aún no está clonado en el servidor:

```bash
git clone https://github.com/Masinguilla/Masinguilla-Control-Deck.git
cd ~/Masinguilla-Control-Deck
```

## Permiso para administrar Docker

Comprueba que el mismo usuario que ejecutará el panel puede consultar Docker:

```bash
docker ps
```

Si aparece un error de permisos, añade ese usuario al grupo docker y vuelve a iniciar sesión en Ubuntu:

```bash
sudo usermod -aG docker "$USER"
```

El grupo docker permite controlar Docker con privilegios equivalentes a administrador del servidor.

## Iniciar el panel

En la misma terminal, define un usuario y una contraseña para el panel. La contraseña se escribe sin mostrarse:

```bash
export CONTROL_DECK_USER=admin
read -r -s -p "Contraseña del panel: " CONTROL_DECK_PASSWORD
echo
export CONTROL_DECK_PASSWORD
./.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Deja esa terminal abierta mientras uses el panel. Desde una tablet conectada a la misma red, abre:

```text
http://192.168.1.8:8000
```

El navegador mostrará el formulario de inicio de sesión del panel.

## Funciones incluidas

- CPU, memoria, almacenamiento, carga y tiempo activo, actualizados cada dos segundos.
- Lista de contenedores Docker y acciones para iniciar, detener y reiniciar.
- Gráficas con historial reciente para CPU, memoria y almacenamiento; toca una tarjeta para ampliar.
- Reloj, contador de TeamSpeak 3 y accesos directos compactos.

## TeamSpeak 3

El servidor debe tener ServerQuery habilitado y accesible desde el panel. El puerto TCP predeterminado de ServerQuery raw es 10011; puede cambiarse en la configuración de TeamSpeak. Crea o usa una cuenta ServerQuery con permiso para consultar clientes. No compartas su contraseña.

Antes de iniciar Uvicorn, añade estas variables en la misma terminal:

```bash
export TEAMSPEAK_QUERY_HOST=127.0.0.1
export TEAMSPEAK_QUERY_PORT=10011
export TEAMSPEAK_QUERY_USER=serveradmin
export TEAMSPEAK_VIRTUAL_SERVER_ID=1
read -r -s -p "Contraseña de ServerQuery: " TEAMSPEAK_QUERY_PASSWORD
echo
export TEAMSPEAK_QUERY_PASSWORD
```

Si TeamSpeak corre en Docker, el puerto ServerQuery debe estar publicado en el host para que el panel pueda alcanzarlo.

## Foto del panel

La foto se mantiene fuera del repositorio público. Después de clonar y actualizar el proyecto en Ubuntu, crea la carpeta y copia el archivo desde PowerShell en el PC:

```powershell
ssh administrador@192.168.1.8 "mkdir -p ~/Masinguilla-Control-Deck/app/static/images"
scp C:\Users\LENOVO\Documents\Masinguilla-Control-Deck\app\static\images\cumpleanos.png administrador@192.168.1.8:~/Masinguilla-Control-Deck/app/static/images/
```

El panel debe mantenerse dentro de la red local. No configures el router para exponer el puerto 8000 a Internet; esta instalación inicial no configura HTTPS.
