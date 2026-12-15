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
./.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8001
```

Deja esa terminal abierta mientras uses el panel. Desde una tablet conectada a la misma red, abre:

```text
http://192.168.1.8:8001
```

El navegador mostrará el formulario de inicio de sesión del panel.

## Funciones incluidas

- CPU, memoria, almacenamiento, carga y tiempo activo, actualizados cada dos segundos.
- Lista de contenedores Docker y acciones para iniciar, detener y reiniciar.
- Gráficas con historial reciente para CPU, memoria y almacenamiento; toca una tarjeta para ampliar.
- Reloj, tareas persistentes, clima, alertas, cronómetro y temporizador.
- Páginas para stacks de Docker, Home Assistant y equipos de Tailscale.
- Reproductor de Navidrome con búsqueda, portadas y controles de reproducción.
- Catálogo para ocultar widgets en cada navegador/tablet.

## Home Assistant y bot de TeamSpeak

Para conectar Home Assistant, crea un token de acceso de larga duración en tu perfil. Antes de arrancar el panel, define la dirección y el token en la terminal del servidor. No pegues el token en el código ni lo compartas por chat:

```bash
export HOME_ASSISTANT_URL="http://IP_DE_HOME_ASSISTANT:8123"
read -r -s -p "Token de Home Assistant: " HOME_ASSISTANT_TOKEN
echo
export HOME_ASSISTANT_TOKEN
```

La página Casa muestra luces e interruptores y permite encenderlos o apagarlos. El servidor del panel debe poder alcanzar Home Assistant en esa dirección.

## Reproductor de Navidrome

En Navidrome crea una API key desde el menú del usuario, en **Players & API keys**. Configura una URL que sea accesible desde Ubuntu. Si el puerto predeterminado 4533 está publicado en el servidor, normalmente puedes usar `http://127.0.0.1:4533`:

```bash
export NAVIDROME_URL="http://127.0.0.1:4533"
read -r -s -p "API key de Navidrome: " NAVIDROME_API_KEY
echo
export NAVIDROME_API_KEY
```

El reproductor busca canciones y las reproduce desde el navegador; la API key permanece en el servidor.

Para excluir el bot de Navidrome del contador de TeamSpeak, puedes excluir su apodo si es único:

```bash
export TEAMSPEAK_EXCLUDED_NICKNAMES="Navidrome"
```

Si prefieres usar el UID, ServerQuery permite consultarlo con `clientlist -uid`. Configúralo en `TEAMSPEAK_EXCLUDED_CLIENT_UIDS`; separa varios UID con comas. Estas variables deben definirse cada vez que se inicie manualmente el panel.

## Clima

Escribe la ciudad en el widget Clima. La ciudad y la selección de widgets se guardan en el navegador de esa tablet. El servidor consulta Open-Meteo para obtener las condiciones actuales.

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
