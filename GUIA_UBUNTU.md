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

En la página Casa aparecerán automáticamente las escenas «SensorMov OFF», «SensorMov ON», «Alarma OFF», «Alarma ON», «Alarma Total OFF» y «Alarma Total ON» si Home Assistant las publica con esos nombres. Pulsa «Activar» para ejecutar una escena. También puedes elegir otras luces, interruptores, ventiladores o automatizaciones desde «Elegir favoritos»; la selección queda guardada en la base de datos del panel y se comparte entre tablets. El servidor del panel debe poder alcanzar Home Assistant en esa dirección.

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

## Integraciones adicionales

Estas conexiones se configuran en Ubuntu, en la terminal desde la que arrancas Uvicorn. Las claves no se escriben en el navegador ni se guardan en Git. Define las variables antes de arrancar el panel; si cierras esa terminal, vuelve a definirlas al iniciar el panel.

### Nextcloud (192.168.1.8:8081)

Crea una contraseña de aplicación desde la configuración personal de Nextcloud. Usa tu nombre de usuario normal y esa contraseña de aplicación:

```bash
export NEXTCLOUD_URL="http://192.168.1.8:8081"
export NEXTCLOUD_USER="TU_USUARIO_NEXTCLOUD"
read -r -s -p "Contraseña de aplicación de Nextcloud: " NEXTCLOUD_APP_PASSWORD
printf '\n'
export NEXTCLOUD_APP_PASSWORD
```

El panel consulta las carpetas mediante WebDAV. No uses la contraseña principal de Nextcloud.

### Jellyfin

Crea una clave en el panel de Jellyfin, en el área de administración de API keys. Cambia la URL si Jellyfin usa otro puerto o nombre de contenedor:

```bash
export JELLYFIN_URL="http://127.0.0.1:8096"
read -r -s -p "Clave API de Jellyfin: " JELLYFIN_API_KEY
printf '\n'
export JELLYFIN_API_KEY
```

### Navidrome

Crea una API key en el menú de usuario de Navidrome (**Players & API keys**). Si corre en otro puerto, ajusta la dirección:

```bash
export NAVIDROME_URL="http://127.0.0.1:4533"
read -r -s -p "Clave API de Navidrome: " NAVIDROME_API_KEY
printf '\n'
export NAVIDROME_API_KEY
```

### Reproductor del bot TeamSpeak (TS3AudioBot)

Esto es independiente de ServerQuery, que se usa para contar usuarios. En TS3AudioBot habilita su Web API y obtén un token con el comando `!api token`. La API suele escuchar en el puerto 58913. Si el bot está en Docker, publica ese puerto solo para la red del servidor.

```bash
export TS3AUDIOBOT_URL="http://127.0.0.1:58913"
export TS3AUDIOBOT_BOT_ID="0"
read -r -p "Usuario/UID del token del bot: " TS3AUDIOBOT_USER
read -r -s -p "Token API de TS3AudioBot: " TS3AUDIOBOT_TOKEN
printf '\n'
export TS3AUDIOBOT_USER TS3AUDIOBOT_TOKEN
```

Si tu API usa otro puerto o ID de bot, sustituye los valores. El panel ofrece estado, canción, cola, anterior, pausa, siguiente y detener.

### AdGuard Home y Nginx Proxy Manager

El panel intenta acceder a AdGuard por el puerto 8080 y al administrador de Nginx Proxy Manager por el 81. También busca sus contenedores para mostrar CPU y memoria. Si Docker les asignó otros nombres, añade, por ejemplo, `export ADGUARD_CONTAINER="adguardhome"` o `export NGINX_CONTAINER="npm"`.

Para que AdGuard entregue estadísticas DNS, configura las mismas credenciales de administrador que usas para entrar a AdGuard:

```bash
export ADGUARD_URL="http://127.0.0.1:8080"
export NGINX_URL="http://127.0.0.1:81"
export ADGUARD_USER="TU_USUARIO_ADGUARD"
read -r -s -p "Contraseña de AdGuard: " ADGUARD_PASSWORD
printf '\n'
export ADGUARD_PASSWORD
```

Sin credenciales de AdGuard se mostrará su disponibilidad y métricas Docker si se detecta el contenedor; la cantidad de consultas y bloqueos requiere la autenticación de su API.

### Tailscale

Instala e inicia sesión en Tailscale en Ubuntu. El proceso del panel consulta la lista local con `tailscale status --json`. Comprueba el resultado ejecutando `tailscale status` con el mismo usuario que inicia Uvicorn.

### Batería ACPI

El porcentaje aparece si Ubuntu detecta una batería mediante ACPI. En servidores de escritorio o máquinas virtuales sin batería, el panel mostrará «Sin batería ACPI».

### Reiniciar y comprobar

Después de definir las variables, inicia el panel en esa misma terminal:

```bash
cd ~/Masinguilla-Control-Deck
source .venv/bin/activate
python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8001
```

Deja la terminal abierta. Si el puerto 8001 ya está ocupado, detén primero el Uvicorn anterior con `Ctrl+C`. Luego abre en la tablet `http://192.168.1.8:8001` y recarga la página. Las integraciones aparecen en su página incluso si aún no se configuraron; el mensaje de cada tarjeta indica lo que falta.

### Comprobar el bot de TeamSpeak

El token que entrega `!api token` tiene el formato `UID:TOKEN`. Pon la parte anterior a `:` en `TS3AUDIOBOT_USER` y la parte posterior en `TS3AUDIOBOT_TOKEN`. Asegúrate de que la Web API esté activada (`[web.api] enabled = true` en la configuración del bot), y que el puerto 58913 esté publicado en el host si corre en Docker. El identificador suele ser `0`; si no, consulta `!bot list` en el chat del bot.

Con las variables definidas en la misma terminal, prueba primero la API desde Ubuntu:

```bash
curl --silent --show-error --user "$TS3AUDIOBOT_USER:$TS3AUDIOBOT_TOKEN" \
  "http://127.0.0.1:58913/api/bot/use/$TS3AUDIOBOT_BOT_ID/(/song)"
```

La tarjeta del panel muestra el error que devuelva la API. Si dice `MissingContext`, verifica que el ID señale un bot activo y que el usuario/UID y token se hayan separado correctamente. TS3AudioBot expone comandos como `song`, `pause`, `play`, `next`, `previous` y `stop` mediante su API autenticada.
