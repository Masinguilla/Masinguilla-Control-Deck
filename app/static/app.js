
/* ==========================================
   MASINGUILLA CONTROL DECK
   JAVASCRIPT PRINCIPAL
========================================== */
console.log("PRUEBA: app.js se está ejecutando");

console.log("ANTES DE LAS FUNCIONES:", {
    loadWidgets: typeof loadWidgets,
    loadShortcuts: typeof loadShortcuts
});

let dashboardAuthorization = "";
let pendingLogin = null;
let resolveLogin = null;
const metricHistory = { cpu: [], memory: [], disk: [] };
let activeMetric = null;
function setText(id,value){const node=document.getElementById(id);if(node)node.textContent=value;return node;}
const metricDetails = {
    cpu: { title: "Procesador", unit: "%" },
    memory: { title: "Memoria RAM", unit: "%" },
    disk: { title: "Almacenamiento", unit: "%" }
};

function requestDashboardLogin(errorMessage = "") {
    document.getElementById("login-error").textContent = errorMessage;
    document.getElementById("login-modal").classList.remove("hidden");
    if (!pendingLogin) {
        pendingLogin = new Promise(resolve => {
            resolveLogin = resolve;
        });
    }
    return pendingLogin;
}

function setupLogin() {
    const form = document.getElementById("login-form");
    form.addEventListener("submit", event => {
        event.preventDefault();
        const username = document.getElementById("login-user").value;
        const password = document.getElementById("login-password").value;
        dashboardAuthorization = "Basic " + btoa(
            Array.from(
                new TextEncoder().encode(username + ":" + password),
                byte => String.fromCharCode(byte)
            ).join("")
        );
        document.getElementById("login-password").value = "";
        document.getElementById("login-modal").classList.add("hidden");
        const resolve = resolveLogin;
        pendingLogin = null;
        resolveLogin = null;
        if (resolve) resolve();
    });
}

async function apiFetch(url, options = {}, attempt = 0) {
    if (!dashboardAuthorization) {
        await requestDashboardLogin();
    }

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", dashboardAuthorization);
    const response = await fetch(url, { ...options, headers });

    if (response.status === 401) {
        dashboardAuthorization = "";
        if (attempt < 1) {
            await requestDashboardLogin("Usuario o contraseña incorrectos.");
            return apiFetch(url, options, attempt + 1);
        }
        throw new Error("No se pudo iniciar sesión.");
    }
    if (response.status === 503) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(detail.detail || "El servidor o Docker no está disponible.");
    }
    return response;
}

/* ==========================================
   1. CARGAR WIDGETS
========================================== */

async function loadWidgets() {
    const container = document.getElementById("widgets-container");

    if (!container) {
        console.error("No se encontró widgets-container");
        return;
    }

    try {
        const response = await apiFetch("/api/widgets");

        if (!response.ok) {
            throw new Error("Error al cargar los widgets");
        }

        const widgets = await response.json();

        container.innerHTML = "";

        if (widgets.length === 0) {
            container.innerHTML = "<p>No hay widgets configurados.</p>";
            return;
        }

        widgets.forEach(widget => {
            if (!widget.visible || !widget.enabled) return;

            const card = document.createElement("article");
            card.className = "widget-card";

            // Aplicar color personalizado
            let widgetConfig = {};

            try {
                widgetConfig = JSON.parse(widget.config || "{}");
            } catch (error) {
                console.error("Error al leer la configuración:", error);
            }

            const widgetColor = widgetConfig.color || "#36cfff";
            card.style.setProperty("--widget-color", widgetColor);

            const title = document.createElement("h3");
            title.textContent = widget.name;

            const type = document.createElement("p");
            type.textContent = "Tipo: " + widget.widget_type;

            const page = document.createElement("span");
            page.textContent = "Página: " + widget.page;

            card.appendChild(title);
            card.appendChild(type);
            card.appendChild(page);

            // Botón EDITAR
            const editWidgetButton = document.createElement("button");
            editWidgetButton.className = "edit-widget-button";
            editWidgetButton.textContent = "EDITAR";

            editWidgetButton.addEventListener("click", async () => {
                const newName = prompt(
                    "Nuevo nombre del widget:",
                    widget.name
                );

                if (newName === null || newName.trim() === "") return;

                try {
                    const response = await apiFetch(`/api/widgets/${widget.id}`, {
                        method: "PATCH",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            name: newName.trim()
                        })
                    });

                    if (!response.ok) {
                        throw new Error("No se pudo editar el widget.");
                    }

                    await loadWidgets();

                } catch (error) {
                    alert(error.message);
                }
            });

            card.appendChild(editWidgetButton);

            // Botón ELIMINAR
            const deleteButton = document.createElement("button");
            deleteButton.className = "delete-widget-button";
            deleteButton.textContent = "ELIMINAR";

            deleteButton.addEventListener("click", async () => {
                const confirmDelete = confirm(
                    "¿Seguro que quieres eliminar " + widget.name + "?"
                );

                if (!confirmDelete) return;

                try {
                    const response = await apiFetch(`/api/widgets/${widget.id}`, {
                        method: "DELETE"
                    });

                    if (!response.ok) {
                        throw new Error("No se pudo eliminar el widget.");
                    }

                    await loadWidgets();

                } catch (error) {
                    alert(error.message);
                }
            });

            card.appendChild(deleteButton);
            container.appendChild(card);
        });

    } catch (error) {
        console.error("Error al cargar widgets:", error);
        container.innerHTML = "<p>No se pudieron cargar los widgets.</p>";
    }
}


/* ==========================================
   2. MODO EDICIÓN
========================================== */

function setupEditMode() {
    const editButton = document.getElementById("edit-mode-toggle");
    const musicSection = document.querySelector("#slide-media .music-section");

    if (!editButton) return;

    const settings = [
        { key: "statusHeight", label: "Tarjetas informativas", min: 65, max: 180, unit: "px", value: 100 },
        { key: "playlistHeight", label: "Alto de listas", min: 75, max: 190, unit: "px", value: 112 },
        { key: "playlistWidth", label: "Ancho de listas", min: 100, max: 240, unit: "px", value: 132 },
        { key: "songHeight", label: "Alto de canciones", min: 38, max: 90, unit: "px", value: 56 },
        { key: "songArtwork", label: "Carátulas de canciones", min: 25, max: 65, unit: "px", value: 40 }
    ];

    const storageKey = "masinguilla-media-sizes";
    let saved = {};

    try {
        saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
    } catch (_) {}

    function applySetting(key, value) {
        const root = document.querySelector("#slide-media");
        if (!root) return;

        const cssVariables = {
            statusHeight: "--media-status-height",
            playlistHeight: "--media-playlist-height",
            playlistWidth: "--media-playlist-width",
            songHeight: "--media-song-height",
            songArtwork: "--media-song-artwork"
        };

        root.style.setProperty(cssVariables[key], `${value}px`);
    }

    function saveSettings() {
        try {
            localStorage.setItem(storageKey, JSON.stringify(saved));
        } catch (_) {}
    }

    if (musicSection && !document.getElementById("media-size-controls")) {
        const panel = document.createElement("div");
        panel.id = "media-size-controls";
        panel.className = "media-size-controls";
        panel.innerHTML = `
            <div class="media-size-controls-heading">
                <strong>⚙ Ajustar tamaños de Multimedia</strong>
                <button type="button" id="media-size-reset">Restablecer</button>
            </div>
            <div class="media-size-controls-grid"></div>
        `;

        musicSection.querySelector(".music-section-heading").after(panel);

        const grid = panel.querySelector(".media-size-controls-grid");

        settings.forEach(setting => {
            const value = Number(saved[setting.key]) || setting.value;
            saved[setting.key] = value;
            applySetting(setting.key, value);

            const control = document.createElement("label");
            control.className = "media-size-control";
            control.innerHTML = `
                <span>${setting.label}: <output>${value}${setting.unit}</output></span>
                <input type="range" min="${setting.min}" max="${setting.max}"
                    value="${value}" step="1" aria-label="${setting.label}">
            `;

            const input = control.querySelector("input");
            const output = control.querySelector("output");

            input.addEventListener("input", () => {
                const newValue = Number(input.value);
                output.textContent = `${newValue}${setting.unit}`;
                saved[setting.key] = newValue;
                applySetting(setting.key, newValue);
                saveSettings();
            });

            grid.appendChild(control);
        });

        panel.querySelector("#media-size-reset").addEventListener("click", () => {
            settings.forEach(setting => {
                saved[setting.key] = setting.value;
                const control = [...grid.querySelectorAll(".media-size-control")]
                    .find(el => el.querySelector("span").textContent.startsWith(setting.label));

                if (control) {
                    control.querySelector("input").value = setting.value;
                    control.querySelector("output").textContent = `${setting.value}${setting.unit}`;
                }

                applySetting(setting.key, setting.value);
            });

            saveSettings();
        });
    }

    editButton.addEventListener("click", () => {
        document.body.classList.toggle("edit-mode");

        const editing = document.body.classList.contains("edit-mode");
        editButton.textContent = editing
            ? "✓ SALIR DE EDICIÓN"
            : "✎ MODO EDICIÓN";
    });
}

/* ==========================================
   3. VENTANA PARA AÑADIR WIDGETS
========================================== */

function setupWidgetModal() {
    const addWidgetButton = document.getElementById("add-widget-button");
    const widgetModal = document.getElementById("widget-modal");
    const cancelWidgetButton = document.getElementById("cancel-widget");

    const saveWidgetButton = document.getElementById("save-widget");
    const widgetNameInput = document.getElementById("widget-name");
    const widgetTypeSelect = document.getElementById("widget-type");
    const widgetColorInput = document.getElementById("widget-color");

    if (
        !addWidgetButton ||
        !widgetModal ||
        !cancelWidgetButton ||
        !saveWidgetButton ||
        !widgetNameInput ||
        !widgetTypeSelect ||
        !widgetColorInput
    ) {
        console.error("Faltan elementos del formulario de widgets.");
        return;
    }

    addWidgetButton.addEventListener("click", () => {
        widgetModal.classList.remove("hidden");
    });

    cancelWidgetButton.addEventListener("click", () => {
        widgetModal.classList.add("hidden");
    });

    saveWidgetButton.addEventListener("click", async () => {
        const name = widgetNameInput.value.trim();
        const type = widgetTypeSelect.value;

        if (!name) {
            alert("Escribe un nombre para el widget.");
            return;
        }

        try {
            const response = await apiFetch("/api/widgets", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    name: name,
                    widget_type: type,
                    page: "Inicio",
                    position: 0,
                    width: 2,
                    height: 1,
                    visible: true,
                    enabled: true,
                    config: JSON.stringify({
                        color: widgetColorInput.value
                    })
                })
            });

            if (!response.ok) {
                throw new Error("No se pudo guardar el widget.");
            }

            alert("¡Widget creado correctamente!");

            widgetModal.classList.add("hidden");
            widgetNameInput.value = "";
            widgetColorInput.value = "#36cfff";

            await loadWidgets();

        } catch (error) {
            alert(error.message);
            console.error(error);
        }
    });
}


/* ==========================================
   4. CENTRO DE OPERACIONES
========================================== */

function loadShortcuts() {
    const container = document.getElementById("shortcuts-container");

    if (!container) {
        console.error("No se encontró shortcuts-container");
        return;
    }

    const shortcuts = [
        {name:"Stacks Docker",description:"Ver y controlar servicios",action:"docker",label:"ABRIR"},
        {name:"Navidrome",description:"Buscar y reproducir música",action:"music",label:"REPRODUCTOR"},
        {name:"Home Assistant",description:"Luces e interruptores",action:"homeassistant",label:"DOMÓTICA"},
        {name:"Tailscale",description:"Dispositivos de tu red privada",action:"network",label:"DISPOSITIVOS"},
        {name:"TeamSpeak 3",description:"Usuarios conectados",action:"teamspeak",label:"CONECTADOS"},
        {name:"Actualizar",description:"Actualizar recursos y servicios",action:"refresh",label:"↻"}
    ];

    container.innerHTML = "";

    shortcuts.forEach(shortcut => {
        const card = document.createElement("article");
        card.className = "shortcut-card";

        const title = document.createElement("h3");
        title.textContent = shortcut.name;

        const description = document.createElement("p");
        description.textContent = shortcut.description;

        const button = document.createElement("button");

        button.disabled = false;
        button.textContent = shortcut.label;
        if (["docker","homeassistant","network"].includes(shortcut.action)) {
            button.addEventListener("click", () => window.setDashboardPage?.(shortcut.action));
        } else if(shortcut.action === "music") {
            button.addEventListener("click", () => document.getElementById("music-search-input").focus());
        } else if (shortcut.action === "refresh") {
            button.addEventListener("click", () => {
                loadSystemMetrics();
                loadAlerts(); loadStacks(); loadTailscale(); loadHomeAssistant(); loadTeamSpeakStatus();
            });
        } else if (shortcut.action === "teamspeak") {
            button.addEventListener("click", () => window.setDashboardPage?.("media"));
        }

        card.appendChild(title);
        card.appendChild(description);
        card.appendChild(button);

        container.appendChild(card);
    });

    console.log("Accesos directos cargados correctamente.");
}


/* ==========================================
   5. MONITORIZACIÓN Y CONTENEDORES
========================================== */

function formatBytes(bytes) {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return value.toFixed(unit === 0 ? 0 : 1) + " " + units[unit];
}

function formatUptime(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return days + " d " + hours + " h " + minutes + " min";
}

function drawLineGraph(svg, points) {
    if (!svg) return;
    svg.replaceChildren();
    const dimensions = svg.viewBox.baseVal;
    const width = dimensions.width || 300;
    const height = dimensions.height || 72;
    const ns = "http://www.w3.org/2000/svg";

    [0.25, 0.5, 0.75].forEach(ratio => {
        const grid = document.createElementNS(ns, "line");
        const y = height * ratio;
        grid.setAttribute("x1", "0");
        grid.setAttribute("x2", String(width));
        grid.setAttribute("y1", String(y));
        grid.setAttribute("y2", String(y));
        grid.setAttribute("class", "chart-grid");
        svg.appendChild(grid);
    });

    if (!points.length) return;
    const coordinates = points.map((point, index) => {
        const x = points.length === 1 ? width : index * width / (points.length - 1);
        const y = height - (Math.max(0, Math.min(100, point.value)) / 100) * (height - 8) - 4;
        return [x, y];
    });
    const pathData = coordinates.map((point, index) =>
        (index === 0 ? "M" : "L") + point[0].toFixed(1) + " " + point[1].toFixed(1)
    ).join(" ");

    ["chart-glow", "chart-line"].forEach(className => {
        const path = document.createElementNS(ns, "path");
        path.setAttribute("d", pathData);
        path.setAttribute("class", className);
        svg.appendChild(path);
    });

    const current = document.createElementNS(ns, "circle");
    current.setAttribute("cx", String(coordinates[coordinates.length - 1][0]));
    current.setAttribute("cy", String(coordinates[coordinates.length - 1][1]));
    current.setAttribute("r", height > 100 ? "5" : "3");
    current.setAttribute("class", "chart-current");
    svg.appendChild(current);
}

function updateMetric(prefix, percent, detail) {
    const value = document.getElementById(prefix + "-value");
    const description = document.getElementById(prefix + "-detail");
    if (value) value.textContent = percent.toFixed(1) + "%";
    if (description) description.textContent = detail;
    const ring=document.getElementById(prefix+"-ring");if(ring)ring.style.setProperty("--metric-value",`${Math.max(0,Math.min(100,percent))}%`);
    const history = metricHistory[prefix];
    history.push({ time: Date.now(), value: percent });
    if (history.length > 60) history.shift();
    const chart=document.getElementById(prefix+"-chart");if(chart)drawLineGraph(chart,history);
}

async function loadSystemMetrics() {
    const connection = document.getElementById("system-connection");
    try {
        const response = await apiFetch("/api/system");
        if (!response.ok) throw new Error("No se pudieron obtener las métricas.");
        const metrics = await response.json();
        updateMetric("cpu", metrics.cpu_percent, metrics.cpu_count + " núcleos lógicos");
        updateMetric("memory", metrics.memory_percent, formatBytes(metrics.memory_used) + " de " + formatBytes(metrics.memory_total));
        updateMetric("disk", metrics.disk_percent, formatBytes(metrics.disk_used) + " de " + formatBytes(metrics.disk_total));
        metricDetails.cpu.meta = metrics.cpu_count + " núcleos lógicos";
        metricDetails.memory.meta = formatBytes(metrics.memory_used) + " usados de " + formatBytes(metrics.memory_total);
        metricDetails.disk.meta = formatBytes(metrics.disk_used) + " usados de " + formatBytes(metrics.disk_total);
        document.getElementById("uptime-value").textContent = "Tiempo activo: " + formatUptime(metrics.uptime_seconds);
        const batteryValue=document.getElementById("battery-value"),batteryBar=document.getElementById("battery-bar");
        if(metrics.battery_percent===null){batteryValue.textContent="Sin batería ACPI";batteryBar.style.width="0%";}
        else{batteryValue.textContent=`${metrics.battery_percent}%${metrics.battery_plugged?" · conectada a corriente":""}`;batteryBar.style.width=`${metrics.battery_percent}%`;}
        document.getElementById("load-value").textContent="Carga del sistema: "+metrics.load_average.map(value=>value.toFixed(2)).join(" · ");
        document.getElementById("metrics-updated").textContent =
            "Actualizado " + new Date(metrics.updated_at * 1000).toLocaleTimeString();
        document.getElementById("connection-label").textContent=`CPU ${Math.round(metrics.cpu_percent)}% · RAM ${Math.round(metrics.memory_percent)}%`;
        const detailModal = document.getElementById("metric-detail-modal");
        if (activeMetric && !detailModal.classList.contains("hidden")) {
            openMetricDetail(activeMetric);
        }
        if (connection) connection.classList.remove("is-offline");
        document.body.classList.remove("server-offline");
    } catch (error) {
        if (connection) {document.getElementById("connection-label").textContent = "Servidor sin conexión";connection.classList.add("is-offline");}
        document.getElementById("metrics-updated").textContent = error.message;
        document.body.classList.add("server-offline");
    }
}

function updateClock() {
    const now = new Date();
    const timeText = now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
    const dateText = now.toLocaleDateString([], {
        weekday: "long",
        day: "numeric",
        month: "long"
    });
    document.getElementById("clock-time").textContent = timeText;
    document.getElementById("clock-date").textContent = dateText;
    const widgetTime=document.getElementById("widget-clock-time"),widgetDate=document.getElementById("widget-clock-date");
    if(widgetTime)widgetTime.textContent=timeText;if(widgetDate)widgetDate.textContent=dateText;
    const hour=now.getHours()%12,minute=now.getMinutes(),second=now.getSeconds();
    const hourHand=document.getElementById("analog-hour-hand"),minuteHand=document.getElementById("analog-minute-hand"),secondHand=document.getElementById("analog-second-hand");
    if(hourHand)hourHand.style.transform=`translateX(-50%) rotate(${hour*30+minute*.5}deg)`;
    if(minuteHand)minuteHand.style.transform=`translateX(-50%) rotate(${minute*6+second*.1}deg)`;
    if(secondHand)secondHand.style.transform=`translateX(-50%) rotate(${second*6}deg)`;
}

async function loadTeamSpeakStatus() {
    const card = document.querySelector(".teamspeak-card");
    if(!card)return;
    try {
        const response = await apiFetch("/api/teamspeak");
        if (!response.ok) throw new Error("No se pudo consultar TeamSpeak.");
        const status = await response.json();
        if (!status.available) {
            setText("teamspeak-count","—");setText("teamspeak-detail",status.message);setText("teamspeak-updated","");
            setText("media-teamspeak-title","TeamSpeak no disponible");setText("media-teamspeak-detail",status.message);
            card.classList.add("is-offline");
            return;
        }

        setText("teamspeak-count",status.clients + (status.clients === 1 ? " conectado" : " conectados"));
        setText("teamspeak-detail",status.server_name + (status.max_clients ? " · " + status.max_clients + " plazas" : ""));
        setText("teamspeak-updated","Actualizado " + new Date().toLocaleTimeString());
        const bot=status.excluded_clients||[];
        setText("media-teamspeak-title",bot.length?"Bot de música conectado":"Bot de música desconectado");
        setText("media-teamspeak-detail",bot.length?bot.map(client=>client.nickname).join(" · ")+" · Usuarios de voz: "+status.clients:"El contador requiere configurar el apodo/UID del bot en el servidor.");
        card.classList.remove("is-offline");
    } catch (error) {
        setText("teamspeak-count","—");setText("teamspeak-detail",error.message);
        setText("media-teamspeak-title","TeamSpeak no disponible");setText("media-teamspeak-detail",error.message);
        card.classList.add("is-offline");
    }
}

function botResultText(value){
    if(typeof value==="string")return value.trim();
    if(value===null||value===undefined)return "Sin información del reproductor.";
    if(Array.isArray(value))return value.map(botResultText).filter(Boolean).join(" · ");
    if(typeof value==="object"){
        if(value.ErrorMessage)return value.ErrorMessage;
        for(const key of ["Value","value","Song","song","Current","current"]){if(value[key]!==undefined)return botResultText(value[key]);}
        const title=value.Title||value.title||value.Name||value.name;
        if(title){const artist=value.Artist||value.artist;return [title,artist].filter(Boolean).join(" · ");}
        return JSON.stringify(value);
    }
    return String(value);
}

function setTeamSpeakBotControlsEnabled(enabled){document.querySelectorAll("[data-tsbot-action]").forEach(button=>button.disabled=!enabled);}

async function loadTeamSpeakBot(){
    setTeamSpeakBotControlsEnabled(false);
    try {
        const response=await apiFetch("/api/teamspeak-bot"),data=await response.json();
        if(!response.ok||data.available===false)throw new Error(data.detail||data.message||"TS3AudioBot no responde.");
        if(!data.configured){setText("tsbot-state","Sin configurar");setText("tsbot-detail",data.message);return;}
        setTeamSpeakBotControlsEnabled(true);
        setText("tsbot-state","Conectado");setText("tsbot-track",botResultText(data.song)||"No hay canción activa");
        const song=data.song?.Value||data.song||{};
        const artist=song.Artist||song.artist||"";
        const duration=song.Duration||song.duration||"";
        setText("tsbot-detail",[artist,duration].filter(Boolean).join(" · ")||"Reproducción conectada a TS3AudioBot");
    } catch(error){setText("tsbot-state","Error de API");setText("tsbot-detail",error.message);}
}

async function controlTeamSpeakBot(action){
    setTeamSpeakBotControlsEnabled(false);
    try {
        const response=await apiFetch(`/api/teamspeak-bot/${action}`,{method:"POST"}),data=await response.json();
        if(!response.ok)throw new Error(data.detail||"El bot rechazó el control.");
        setText("tsbot-state","Comando enviado");setTimeout(loadTeamSpeakBot,700);
    } catch(error){setText("tsbot-state","Error");setText("tsbot-detail",error.message);setTeamSpeakBotControlsEnabled(true);}
}
async function loadNextcloudFolders(){
    const list=document.getElementById("nextcloud-folders"),status=document.getElementById("nextcloud-status");list.replaceChildren();status.textContent="Leyendo carpetas…";
    try{const response=await apiFetch("/api/nextcloud/folders"),data=await response.json();if(!response.ok||data.available===false||!data.configured)throw new Error(data.message||data.detail||"No se pudo conectar con Nextcloud.");status.textContent=`${data.folders.length} carpetas en tu cuenta`;if(!data.folders.length){list.textContent="No hay carpetas en la raíz de tu cuenta.";return;}data.folders.forEach(folder=>{const link=document.createElement("a");link.className="nextcloud-folder";link.href=folder.url;link.target="_blank";link.rel="noopener";const icon=document.createElement("span");icon.textContent="▰";const name=document.createElement("strong");name.textContent=folder.name;link.append(icon,name);list.appendChild(link);});}
    catch(error){status.textContent=error.message;}
}

async function loadInfrastructureStatus(){
    try{const response=await apiFetch("/api/infrastructure"),data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudieron leer los servicios.");
        const adguard=data.services.adguard,nginx=data.services.nginx;
        setText("adguard-state",adguard.reachable?"En línea":"Sin conexión");setText("adguard-detail",adguard.stats_error||adguard.message);const stats=adguard.stats||{},sumStats=values=>Array.isArray(values)?values.reduce((sum,value)=>sum+(Number(value)||0),0):(Number(values)||0);setText("adguard-queries",stats.num_dns_queries!==undefined?Number(stats.num_dns_queries).toLocaleString("es-ES"):Array.isArray(stats.dns_queries)?sumStats(stats.dns_queries).toLocaleString("es-ES"):"Sin API");setText("adguard-blocked",stats.num_blocked_filtering!==undefined?Number(stats.num_blocked_filtering).toLocaleString("es-ES"):Array.isArray(stats.blocked_filtering)?sumStats(stats.blocked_filtering).toLocaleString("es-ES"):"—");setText("adguard-cpu",adguard.resources?`${adguard.resources.cpu_percent}%`:"—");setText("adguard-memory",adguard.resources?`${formatBytes(adguard.resources.memory_used)} / ${formatBytes(adguard.resources.memory_limit)}`:"—");
        setText("nginx-state",nginx.reachable?"En línea":"Sin conexión");setText("nginx-detail",nginx.message);setText("nginx-container",nginx.container_state||"No detectado");setText("nginx-cpu",nginx.resources?`${nginx.resources.cpu_percent}%`:"—");setText("nginx-memory",nginx.resources?`${formatBytes(nginx.resources.memory_used)} / ${formatBytes(nginx.resources.memory_limit)}`:"—");
    }catch(error){setText("adguard-state","Error");setText("adguard-detail",error.message);setText("nginx-state","Error");setText("nginx-detail",error.message);}
}

let jellyfinCoverObjectUrl="";
async function setJellyfinArtwork(itemId){
    const art=document.getElementById("jellyfin-artwork");
    if(art.dataset.itemId===String(itemId||""))return;
    art.dataset.itemId=String(itemId||"");
    if(jellyfinCoverObjectUrl){URL.revokeObjectURL(jellyfinCoverObjectUrl);jellyfinCoverObjectUrl="";}
    art.style.backgroundImage="";
    if(!itemId)return;
    try{const response=await apiFetch(`/api/jellyfin/image/${encodeURIComponent(itemId)}`);if(!response.ok)return;jellyfinCoverObjectUrl=URL.createObjectURL(await response.blob());art.style.backgroundImage=`url("${jellyfinCoverObjectUrl}")`;}catch(_){/* La imagen es opcional; el título y el estado siguen visibles. */}
}

async function loadJellyfinNowPlaying() {
    try {
        const response=await apiFetch("/api/jellyfin/now-playing");const data=await response.json();
        const title=document.getElementById("jellyfin-title"),detail=document.getElementById("jellyfin-detail");
        const item=data.sessions?.[0],art=document.getElementById("jellyfin-artwork"),fill=document.getElementById("jellyfin-progress-fill"),position=document.getElementById("jellyfin-position");
        if(!response.ok||data.available===false){title.textContent="Jellyfin no disponible";detail.textContent=data.message||data.detail||"Revisa la conexión.";await setJellyfinArtwork("");fill.style.width="0";position.textContent="";return;}
        if(!data.configured){title.textContent="Configura Jellyfin";detail.textContent=data.message;await setJellyfinArtwork("");return;}
        if(!item){title.textContent="Nada se está reproduciendo";detail.textContent="Cuando Jellyfin reproduzca en la PC aparecerá aquí.";await setJellyfinArtwork("");fill.style.width="0";position.textContent="";return;}
        title.textContent=item.series?`${item.series} · ${item.title}`:item.title;
        detail.textContent=`${item.user||"Usuario"} · ${item.device||"Dispositivo"} · ${item.paused?"En pausa":"Reproduciendo"}${item.item_type?" · "+item.item_type:""}`;
        await setJellyfinArtwork(item.item_id);
        const duration=Number(item.duration_seconds)||0,current=Number(item.position_seconds)||0;fill.style.width=duration?`${Math.min(100,current/duration*100)}%`:"0";position.textContent=duration?`${musicTime(current)} / ${musicTime(duration)}`:"";
    }catch(error){document.getElementById("jellyfin-title").textContent="Jellyfin no disponible";document.getElementById("jellyfin-detail").textContent=error.message;}
}

const smartWidgets = [
    ["clock", "Reloj digital"], ["analogclock", "Reloj analógico"], ["alarm", "Alarma"],
    ["stopwatch", "Cronómetro"], ["timer", "Temporizador"], ["tasks", "Tareas"],
    ["weather", "Clima"], ["alerts", "Alertas"], ["homeassistant", "Home Assistant"],
    ["teamspeak", "TeamSpeak"], ["dockerstacks", "Stacks Docker"], ["tailscale", "Tailscale"],
    ["navidrome", "Navidrome"], ["jellyfin", "Jellyfin"], ["nextcloud", "Nextcloud"],
    ["dns", "DNS"], ["reverseproxy", "Proxy inverso"], ["calendar", "Calendario"], ["notes", "Notas"]
];
const widgetVisibilityKey = "masinguilla-widget-visibility";

function setupPagesAndWidgetCatalog() {
    const pageOrder=["home","clock","docker","homeassistant","media","nextcloud","infrastructure","network","planner"];
    const pageNames={home:"Inicio",clock:"Reloj",docker:"Docker",homeassistant:"Casa",media:"Multimedia",nextcloud:"Nextcloud",infrastructure:"DNS y proxy inverso",network:"Tailscale",planner:"Calendario y notas"};
    const contentFor=page=>document.getElementById("page-content-"+page);
    function move(selector,page){const node=document.querySelector(selector);if(node)contentFor(page).appendChild(node);return node;}
    move(".monitor-section","home");
    const clockSource=document.querySelector(".smart-widgets-section");
    ["stopwatch","timer"].forEach(id=>{const card=clockSource?.querySelector(`[data-widget-id="${id}"]`);if(card)contentFor("clock").appendChild(card);});
    [".welcome",".shortcuts-section",".smart-widgets-section",".widgets-section",".overview",".smart-widgets-heading","#widget-modal","#widget-picker-modal","#docker-modal",".dashboard > footer"].forEach(selector=>document.querySelector(selector)?.remove());
    move("#docker-page","docker"); move("#homeassistant-page","homeassistant"); move("#network-page","network");
    const musicSection=move(".music-section","media");
    const mediaStatusGrid=document.querySelector(".media-status-grid");
    if(musicSection&&mediaStatusGrid)contentFor("media").insertBefore(musicSection,mediaStatusGrid);
    ["docker-page","homeassistant-page","network-page"].forEach(id=>{const section=document.getElementById(id);if(section){section.hidden=false;section.classList.remove("hidden","content-page");}});
    const metricModal=document.getElementById("metric-detail-modal");if(metricModal)document.querySelector(".dashboard").appendChild(metricModal);

    const pageButtons = [...document.querySelectorAll("[data-page-target]")];
    const viewport=document.getElementById("page-viewport");
    const pages=[...document.querySelectorAll("[data-slide-page]")];
    const dots=document.getElementById("page-dots");
    dots.replaceChildren();
    pages.forEach((page,index)=>{const dot=document.createElement("button");dot.type="button";dot.className="page-dot";dot.setAttribute("aria-label",`Ir a ${pageNames[page.dataset.slidePage]}`);dot.addEventListener("click",()=>selectPage(page.dataset.slidePage));dots.appendChild(dot);});
    function updateCurrentPage(){
        const index=Math.max(0,Math.min(pages.length-1,Math.round(viewport.scrollLeft/Math.max(1,viewport.clientWidth))));
        const page=pages[index];if(!page)return;
        const pageName=page.dataset.slidePage;
        pageButtons.forEach(button=>{const active=button.dataset.pageTarget===pageName;button.classList.toggle("active",active);button.setAttribute("aria-current",active?"page":"false");});
        [...dots.children].forEach((dot,dotIndex)=>dot.classList.toggle("active",dotIndex===index));
        document.getElementById("page-counter").textContent=`${index+1} / ${pages.length}`;
        localStorage.setItem("masinguilla-active-page",pageName);
    }
    function selectPage(page) {
        const target=pages.find(item=>item.dataset.slidePage===page);if(!target)return;
        viewport.scrollTo({left:target.offsetLeft,behavior:"smooth"});
        if (page === "docker") {loadStacks();loadDockerContainers();}
        if (page === "network") loadTailscale();
        if (page === "homeassistant") loadHomeAssistant();
        if (page === "media") {loadJellyfinNowPlaying();loadTeamSpeakStatus();loadTeamSpeakBot();}
        if (page === "nextcloud") loadNextcloudFolders();
        if (page === "infrastructure") loadInfrastructureStatus();
        if (page === "planner") loadPlannerMonth();
    }
    window.setDashboardPage = selectPage;
    pageButtons.forEach(button => button.addEventListener("click", () => selectPage(button.dataset.pageTarget)));
    document.querySelectorAll("[data-open-page]").forEach(button => button.addEventListener("click", () => selectPage(button.dataset.openPage)));
    document.getElementById("page-previous").addEventListener("click",()=>{const i=pages.findIndex(page=>page.dataset.slidePage===document.querySelector(".page-tab.active")?.dataset.pageTarget);selectPage(pageOrder[Math.max(0,i-1)]);});
    document.getElementById("page-next").addEventListener("click",()=>{const i=pages.findIndex(page=>page.dataset.slidePage===document.querySelector(".page-tab.active")?.dataset.pageTarget);selectPage(pageOrder[Math.min(pageOrder.length-1,i+1)]);});
    viewport.addEventListener("scroll",()=>window.requestAnimationFrame(updateCurrentPage),{passive:true});
    window.addEventListener("resize",updateCurrentPage);
    document.addEventListener("keydown",event=>{if(!["ArrowLeft","ArrowRight"].includes(event.key)||event.target.closest("input,textarea,select,button,a,[contenteditable=true]"))return;const i=pageOrder.indexOf(document.querySelector(".page-tab.active")?.dataset.pageTarget);const next=i+(event.key==="ArrowRight"?1:-1);if(pageOrder[next])selectPage(pageOrder[next]);});

    const savedPage=localStorage.getItem("masinguilla-active-page");
    if(savedPage&&pageOrder.includes(savedPage))selectPage(savedPage);else updateCurrentPage();
    document.getElementById("jellyfin-refresh").addEventListener("click",loadJellyfinNowPlaying);
    document.getElementById("tsbot-refresh").addEventListener("click",loadTeamSpeakBot);
    document.getElementById("nextcloud-refresh").addEventListener("click",loadNextcloudFolders);
    document.getElementById("refresh-stacks").addEventListener("click",()=>{loadStacks();loadDockerContainers();});
    document.querySelectorAll("[data-tsbot-action]").forEach(button=>button.addEventListener("click",()=>controlTeamSpeakBot(button.dataset.tsbotAction)));
    setupDraggableCards();
}

function setupDraggableCards(){
    const selector=".swipe-page .metric-card,.swipe-page .smart-widget,.swipe-page .service-panel,.swipe-page .device-card,#page-content-media>.media-status-grid,#page-content-media>.music-section";
    const dragCardFrom=node=>node.closest("#page-content-media>.media-status-grid,#page-content-media>.music-section")||node.closest(selector);
    const orderKey=parent=>"masinguilla-card-order:"+(parent.id==="page-content-media"?"media-v2":parent.id||parent.className);
    const restore=()=>{document.querySelectorAll(selector).forEach((card,index)=>{card.dataset.dragKey=card.id||card.dataset.dragKey||`card-${index}`;card.dataset.dragCard="true";card.draggable=document.body.classList.contains("edit-mode");const parent=card.parentElement,key=orderKey(parent);let saved=[];try{saved=JSON.parse(localStorage.getItem(key)||"[]");}catch{}if(saved.length){const ordered=[...parent.children].sort((a,b)=>{const ai=saved.indexOf(a.dataset.dragKey),bi=saved.indexOf(b.dataset.dragKey);return (ai<0?999:ai)-(bi<0?999:bi);});ordered.forEach(item=>parent.appendChild(item));}});};
    restore();new MutationObserver(restore).observe(document.body,{attributes:true,attributeFilter:["class"]});
    let dragged=null;document.addEventListener("dragstart",event=>{const card=dragCardFrom(event.target);if(!document.body.classList.contains("edit-mode")||!card)return;dragged=card;card.classList.add("dragging");event.dataTransfer.effectAllowed="move";});
    document.addEventListener("dragend",()=>{dragged?.classList.remove("dragging");dragged=null;});
    document.addEventListener("dragover",event=>{const target=dragCardFrom(event.target);if(dragged&&target&&target!==dragged&&target.parentElement===dragged.parentElement)event.preventDefault();});
    document.addEventListener("drop",event=>{const target=dragCardFrom(event.target);if(!dragged||!target||target===dragged||target.parentElement!==dragged.parentElement)return;event.preventDefault();const parent=target.parentElement,after=event.clientY>target.getBoundingClientRect().top+target.offsetHeight/2;parent.insertBefore(dragged,after?target.nextSibling:target);localStorage.setItem(orderKey(parent),JSON.stringify([...parent.children].map(card=>card.dataset.dragKey)));});
    let mediaPointer=null;document.addEventListener("pointerdown",event=>{const handle=event.target.closest("#page-content-media [data-media-drag-handle]");if(!document.body.classList.contains("edit-mode")||!handle||event.button>0)return;const card=dragCardFrom(handle);if(!card)return;event.preventDefault();mediaPointer={card,pointerId:event.pointerId};card.classList.add("dragging");});
    document.addEventListener("pointerup",event=>{if(!mediaPointer||mediaPointer.pointerId!==event.pointerId)return;const {card}=mediaPointer,target=dragCardFrom(document.elementFromPoint(event.clientX,event.clientY));card.classList.remove("dragging");if(target&&target!==card&&target.parentElement===card.parentElement){const parent=card.parentElement,after=event.clientY>target.getBoundingClientRect().top+target.offsetHeight/2;parent.insertBefore(card,after?target.nextSibling:target);localStorage.setItem(orderKey(parent),JSON.stringify([...parent.children].map(item=>item.dataset.dragKey)));}mediaPointer=null;});
    document.addEventListener("pointercancel",()=>{mediaPointer?.card.classList.remove("dragging");mediaPointer=null;});
}

async function loadTasks() {
    const list = document.getElementById("task-list");
    const errorNode = document.getElementById("task-error");
    try {
        const response = await apiFetch("/api/tasks");
        if (!response.ok) {
            const problem = await response.json().catch(() => ({}));
            throw new Error(problem.detail || "No se pudieron cargar las tareas.");
        }
        const tasks = await response.json();
        errorNode.textContent = "";
        list.replaceChildren();
        if (!tasks.length) { list.innerHTML = '<li class="muted">No tienes tareas pendientes.</li>'; return; }
        tasks.forEach(task => {
            const row = document.createElement("li");
            row.className = task.completed ? "task-completed" : "";
            const check = document.createElement("input");
            check.type = "checkbox"; check.checked = task.completed; check.setAttribute("aria-label", "Marcar tarea");
            check.addEventListener("change", async () => {
                try { const updated = await apiFetch(`/api/tasks/${task.id}`, { method: "PATCH", headers: {"Content-Type":"application/json"}, body: JSON.stringify({completed: check.checked}) }); if (!updated.ok) throw new Error("No se pudo actualizar la tarea."); await loadTasks(); }
                catch(error) { check.checked=!check.checked; errorNode.textContent=error.message; }
            });
            const title = document.createElement("span"); title.textContent = task.title;
            const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "×"; remove.setAttribute("aria-label", "Eliminar tarea");
            remove.addEventListener("click", async () => { try { const deleted=await apiFetch(`/api/tasks/${task.id}`, {method:"DELETE"}); if(!deleted.ok) throw new Error("No se pudo eliminar la tarea."); loadTasks(); } catch(error) { errorNode.textContent=error.message; } });
            row.append(check, title, remove); list.appendChild(row);
        });
    } catch (error) { errorNode.textContent=error.message; list.innerHTML = ""; const li = document.createElement("li"); li.className="muted"; li.textContent="No se pudo cargar la lista."; list.appendChild(li); }
}

function setupTasks() {
    document.getElementById("task-form").addEventListener("submit", async event => {
        event.preventDefault();
        const input = document.getElementById("task-input");
        const title = input.value.trim(); if (!title) return;
        const button=event.currentTarget.querySelector("button[type=submit]");
        const errorNode=document.getElementById("task-error");
        button.disabled=true;
        try {
            const response = await apiFetch("/api/tasks", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({title})});
            if (!response.ok) { const problem=await response.json().catch(()=>({})); throw new Error(problem.detail || "No se pudo guardar la tarea."); }
            input.value = ""; errorNode.textContent=""; await loadTasks();
        } catch(error) { errorNode.textContent=error.message; }
        finally { button.disabled=false; input.focus(); }
    });
    loadTasks();
}

const weatherDescriptions = {0:"Despejado",1:"Mayormente despejado",2:"Parcialmente nublado",3:"Nublado",45:"Niebla",48:"Niebla",51:"Llovizna",53:"Llovizna",55:"Llovizna intensa",61:"Lluvia ligera",63:"Lluvia",65:"Lluvia fuerte",71:"Nieve",80:"Chubascos",81:"Chubascos",82:"Chubascos fuertes",95:"Tormenta",96:"Tormenta con granizo",99:"Tormenta intensa"};
async function loadWeather() {
    const city = localStorage.getItem("masinguilla-weather-city") || "";
    const input = document.getElementById("weather-city");
    if (city && !input.value) input.value = city;
    const content = document.getElementById("weather-content");
    if (!city) { content.innerHTML = "<strong>—°</strong><span>Escribe tu ciudad para empezar</span>"; return; }
    try {
        let place, current;
        try {
            const geocodeUrl=new URL("https://geocoding-api.open-meteo.com/v1/search");
            geocodeUrl.search=new URLSearchParams({name:city,count:"1",language:"es",format:"json"});
            const geocodeResponse=await fetch(geocodeUrl);
            if(!geocodeResponse.ok) throw new Error("Geocodificación no disponible");
            const geocode=await geocodeResponse.json();
            if(!geocode.results?.length) throw new Error("No se encontró esa ciudad.");
            place=geocode.results[0];
            const forecastUrl=new URL("https://api.open-meteo.com/v1/forecast");
            forecastUrl.search=new URLSearchParams({latitude:place.latitude,longitude:place.longitude,current:"temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m",timezone:"auto"});
            const forecastResponse=await fetch(forecastUrl);
            if(!forecastResponse.ok) throw new Error("Pronóstico no disponible");
            current=(await forecastResponse.json()).current;
        } catch (clientError) {
            const response=await apiFetch("/api/weather?city=" + encodeURIComponent(city));
            const data=await response.json();
            if (!response.ok) throw new Error(data.detail || clientError.message || "No se pudo consultar el clima.");
            place={name:data.city,country:data.country}; current=data.current;
        }
        content.replaceChildren();
        const temp = document.createElement("strong"); temp.textContent = Math.round(current.temperature_2m) + "°";
        const desc = document.createElement("span"); desc.textContent = `${place.name}, ${place.country || ""} · ${weatherDescriptions[current.weather_code] || "Condición actual"}`;
        content.append(temp, desc);
        document.getElementById("weather-extra").textContent = `Sensación ${Math.round(current.apparent_temperature)}° · Humedad ${current.relative_humidity_2m}% · Viento ${Math.round(current.wind_speed_10m)} km/h`;
    } catch (error) { content.innerHTML = ""; const message=document.createElement("span"); message.textContent=error.message; content.appendChild(message); }
}
function setupWeather() {
    document.getElementById("weather-save-city").addEventListener("click", () => { const city=document.getElementById("weather-city").value.trim(); if (!city) return; localStorage.setItem("masinguilla-weather-city", city); loadWeather(); });
    document.getElementById("weather-city").addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); document.getElementById("weather-save-city").click(); } });
    loadWeather(); window.setInterval(loadWeather, 15 * 60 * 1000);
}

async function loadAlerts() {
    const list=document.getElementById("alert-list");
    try {
        const response=await apiFetch("/api/alerts"); if (!response.ok) throw new Error("No se pudo comprobar el estado.");
        const data=await response.json();
        document.getElementById("alert-count").textContent=data.count ? `${data.count} alerta${data.count===1?"":"s"}` : "Todo en orden";
        list.replaceChildren();
        if (!data.alerts.length) { const li=document.createElement("li"); li.className="muted"; li.textContent="Servidor y contenedores estables"; list.appendChild(li); return; }
        data.alerts.forEach(alert => { const li=document.createElement("li"); li.className="alert-item " + alert.level; const title=document.createElement("strong"); title.textContent=alert.title; const detail=document.createElement("span"); detail.textContent=alert.detail; li.append(title,detail); list.appendChild(li); });
    } catch (error) { list.innerHTML=""; const li=document.createElement("li"); li.className="muted"; li.textContent=error.message; list.appendChild(li); }
}

async function loadHomeAssistant() {
    try {
        const response=await apiFetch("/api/homeassistant");const data=await response.json();
        const stats=document.getElementById("ha-stats");
        if(!response.ok||!data.configured||data.available===false){const message=data.message||data.detail||"Home Assistant no está disponible.";setText("ha-page-status",message);stats.textContent="Revisa la conexión configurada en Ubuntu.";document.getElementById("ha-favorites-list").textContent=message;document.getElementById("ha-favorite-options").replaceChildren();return;}
        setText("ha-page-status","Home Assistant conectado");stats.textContent="Las selecciones se guardan en el servidor y se comparten entre tus dispositivos.";
        const link=document.getElementById("ha-page-link");link.href=data.url;link.classList.remove("hidden");
        await loadHomeAssistantEntities();
    }catch(error){setText("ha-page-status",error.message);setText("ha-stats",error.message);}
}

let homeAssistantEntities=[];

async function loadHomeAssistantEntities() {
    const list=document.getElementById("ha-favorites-list"),options=document.getElementById("ha-favorite-options");
    try {
        const response=await apiFetch("/api/homeassistant/favorites"); const data=await response.json();
        if(!response.ok) throw new Error(data.detail || "No se pudieron consultar las entidades.");
        homeAssistantEntities=data.entities||[];
        const favorites=homeAssistantEntities.filter(entity=>entity.favorite);
        const missingScenes=data.default_scenes_missing||[];
        setText("ha-stats",missingScenes.length?`No encontré estas escenas: ${missingScenes.join(", ")}`:`${favorites.length} favoritos · ${homeAssistantEntities.length} entidades disponibles`);
        list.replaceChildren();
        if(!favorites.length){const empty=document.createElement("p");empty.className="muted ha-favorites-empty";empty.textContent="No se encontraron tus escenas favoritas. Pulsa «Elegir favoritos» para buscarlas o revisar los nombres en Home Assistant.";list.appendChild(empty);}
        favorites.forEach(entity=>{
            const row=document.createElement("article");row.className="ha-favorite-item";
            const identity=document.createElement("div");identity.className="ha-favorite-identity";
            const name=document.createElement("strong");name.textContent=entity.name;
            const isScene=entity.domain==="scene";const detail=document.createElement("span");detail.textContent=isScene?"Escena · lista para activar":entity.domain.replace("_"," ")+" · "+(entity.state==="on"?"Activo":entity.state==="off"?"Inactivo":entity.state);
            identity.append(name,detail);
            const toggle=document.createElement("button");toggle.type="button";toggle.className="ha-control-toggle";toggle.textContent=isScene?"Activar":entity.domain==="automation"?(entity.state==="on"?"Desactivar":"Activar"):(entity.state==="on"?"Apagar":"Encender");toggle.disabled=!isScene&&["unavailable","unknown"].includes(entity.state);toggle.setAttribute("aria-label",`${toggle.textContent} ${entity.name}`);
            toggle.addEventListener("click",async()=>{toggle.disabled=true;try{const result=await apiFetch(`/api/homeassistant/entities/${encodeURIComponent(entity.entity_id)}/toggle`,{method:"POST"}),answer=await result.json();if(!result.ok)throw new Error(answer.detail||"Home Assistant no pudo controlar esta entidad.");await new Promise(resolve=>setTimeout(resolve,350));await loadHomeAssistantEntities();}catch(error){setText("ha-page-status",error.message);toggle.disabled=false;}});
            row.append(identity,toggle);list.appendChild(row);
        });
        renderHomeAssistantFavoriteOptions(document.getElementById("ha-favorite-search").value);
    }catch(error){list.textContent=error.message;options.replaceChildren();}
}

function renderHomeAssistantFavoriteOptions(query=""){
    const options=document.getElementById("ha-favorite-options"),needle=query.trim().toLocaleLowerCase();options.replaceChildren();
    const visible=homeAssistantEntities.filter(entity=>entity.name.toLocaleLowerCase().includes(needle)||entity.entity_id.toLocaleLowerCase().includes(needle));
    if(!visible.length){options.textContent="No hay entidades que coincidan con la búsqueda.";return;}
    visible.forEach(entity=>{const label=document.createElement("label");label.className="ha-favorite-option";const checkbox=document.createElement("input");checkbox.type="checkbox";checkbox.checked=entity.favorite;checkbox.disabled=["unavailable","unknown"].includes(entity.state);const name=document.createElement("span");name.textContent=entity.name;const domain=document.createElement("small");domain.textContent=entity.domain.replace("_"," ");label.append(checkbox,name,domain);checkbox.addEventListener("change",async()=>{checkbox.disabled=true;const selected=homeAssistantEntities.filter(item=>item.favorite).map(item=>item.entity_id);const ids=checkbox.checked?[...selected,entity.entity_id]:selected.filter(id=>id!==entity.entity_id);try{const result=await apiFetch("/api/homeassistant/favorites",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({entity_ids:ids})}),answer=await result.json();if(!result.ok)throw new Error(answer.detail||"No se pudo guardar la selección.");await loadHomeAssistantEntities();}catch(error){setText("ha-page-status",error.message);await loadHomeAssistantEntities();}});options.appendChild(label);});
}

function setupHomeAssistantFavorites(){
    const button=document.getElementById("ha-favorites-edit-toggle"),picker=document.getElementById("ha-favorite-picker"),search=document.getElementById("ha-favorite-search");
    button.addEventListener("click",()=>{picker.classList.toggle("hidden");button.textContent=picker.classList.contains("hidden")?"Elegir favoritos":"Cerrar selector";});
    search.addEventListener("input",()=>renderHomeAssistantFavoriteOptions(search.value));
}

async function loadStacks() {
    const grid=document.getElementById("stack-grid");
    try {
        const response=await apiFetch("/api/docker/stacks"); const stacks=await response.json(); if (!response.ok) throw new Error(stacks.detail || "No se pudieron cargar los stacks.");
        const total=stacks.reduce((sum,stack)=>sum+stack.total,0), running=stacks.reduce((sum,stack)=>sum+stack.running,0);
        document.getElementById("docker-stack-summary").textContent=`${stacks.length} stacks · ${running}/${total} activos`;
        grid.replaceChildren(); if (!stacks.length) { grid.textContent="No hay proyectos Docker detectados."; return; }
        stacks.forEach(stack => {
            const card=document.createElement("article"); card.className="stack-card";
            const heading=document.createElement("div"); heading.className="stack-heading";
            const name=document.createElement("h3"); name.textContent=stack.name;
            const summary=document.createElement("span"); summary.textContent=`${stack.running}/${stack.total} activos`;
            heading.append(name,summary); card.appendChild(heading);
            stack.containers.forEach(item => {
                const service=document.createElement("span");service.className="stack-service-pill";service.textContent=`${item.service||item.name} · ${item.state}`;service.classList.toggle("state-running",item.state==="running");service.classList.toggle("state-stopped",item.state!=="running");card.appendChild(service);
            });
            grid.appendChild(card);
        });
    } catch(error) { grid.textContent=error.message; document.getElementById("docker-stack-summary").textContent=error.message; }
}

async function loadTailscale() {
    const list=document.getElementById("tailscale-list"), summary=document.getElementById("tailscale-summary");
    try {
        const response=await apiFetch("/api/tailscale"); const data=await response.json();
        if (!response.ok || !data.available) { const message=data.message||data.detail||"Tailscale no está disponible.";summary.textContent=message;list.replaceChildren();return; }
        summary.textContent=`${data.online} activos de ${data.total} equipos · este servidor: ${data.self}`; list.replaceChildren();
        data.devices.forEach(device => { const card=document.createElement("article"); card.className="device-card"; const name=document.createElement("h3"); name.textContent=device.name; const detail=document.createElement("p"); detail.textContent=[device.user,device.os,...(device.ips||[]),!device.online&&device.last_seen?`Visto: ${device.last_seen}`:""].filter(Boolean).join(" · "); const state=document.createElement("span"); state.className=device.online?"state-running":"state-stopped"; state.textContent=device.online?"Activa ahora":"Desconectada"; card.append(name,detail,state); list.appendChild(card); });
    } catch(error) { summary.textContent=error.message;list.replaceChildren(); }
}

let musicQueue=[];
let musicQueueIndex=-1;
let musicCoverObjectUrl="";
let musicStarred=new Set();
let musicRemoteSeq=-1;
let musicRemoteBusy=false;
let musicShowFavorites=false;
let musicRemotePlaying=false;
let musicRemoteQueueReady=false;
let musicShuffleEnabled=localStorage.getItem("masinguilla-music-shuffle")==="true";
let musicShuffleNextIndex=-1;
let musicShuffleHistory=[];
const musicTouchDevice=()=>window.matchMedia("(pointer: coarse)").matches||/Android|iPad|Tablet/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const musicIsRemote=()=>localStorage.getItem("masinguilla-music-output-v3")==="computer";
const musicIsComputerPlayer=()=>localStorage.getItem("masinguilla-computer-player")==="true";

function musicGetNextIndex(){
    if(!musicQueue.length)return -1;
    if(musicShuffleEnabled){
        if(musicShuffleNextIndex>=0&&musicShuffleNextIndex<musicQueue.length&&musicShuffleNextIndex!==musicQueueIndex)return musicShuffleNextIndex;
        const choices=musicQueue.map((_,index)=>index).filter(index=>index!==musicQueueIndex);
        musicShuffleNextIndex=choices.length?choices[Math.floor(Math.random()*choices.length)]:-1;
        return musicShuffleNextIndex;
    }
    return musicQueueIndex<0?0:(musicQueueIndex+1<musicQueue.length?musicQueueIndex+1:-1);
}

function updateMusicNextTrack(){
    const index=musicGetNextIndex();
    setText("music-next-track",index>=0?(musicQueue[index]?.title||"Sin título"):(musicQueue.length?"Fin de la lista":"—"));
}

function resetMusicSequence(){
    musicShuffleNextIndex=-1;
    musicShuffleHistory=[];
    updateMusicNextTrack();
}

function updateMusicShuffleButton(){
    const button=document.getElementById("music-shuffle");
    if(!button)return;
    button.classList.toggle("is-active",musicShuffleEnabled);
    button.setAttribute("aria-pressed",String(musicShuffleEnabled));
    button.setAttribute("aria-label",musicShuffleEnabled?"Desactivar reproducción aleatoria":"Activar reproducción aleatoria");
    button.title=musicShuffleEnabled?"Aleatorio activado":"Aleatorio desactivado";
}

function toggleMusicShuffle(){
    musicShuffleEnabled=!musicShuffleEnabled;
    localStorage.setItem("masinguilla-music-shuffle",String(musicShuffleEnabled));
    musicShuffleNextIndex=-1;
    updateMusicShuffleButton();
    updateMusicNextTrack();
}

async function musicRemoteCommand(action,extra={}) {
    const response=await apiFetch("/api/navidrome/remote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...extra})});
    const data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo enviar el control al reproductor.");musicRemotePlaying=Boolean(data.playing);musicRemoteQueueReady=Boolean(data.queue?.length&&Number(data.index)>=0);return data;
}

async function musicRemotePoll() {
    if(musicTouchDevice()||!musicIsComputerPlayer()||musicRemoteBusy)return;
    try {
        const audio=document.getElementById("music-audio"),position=Math.floor(Number(audio.currentTime)||0);
        const response=await apiFetch(`/api/navidrome/remote?player=true&position=${position}`),state=await response.json();
        musicRemotePlaying=Boolean(state.playing);
        musicRemoteQueueReady=Boolean(state.queue?.length&&Number(state.index)>=0);
        setMusicPlayState(musicRemotePlaying);
        if(!response.ok||state.seq===musicRemoteSeq)return;
        musicRemoteSeq=state.seq;
        if(state.action==="play"||state.action==="next"||state.action==="previous") {
            const song=state.queue?.[state.index];if(!song)return;
            musicQueue=state.queue;musicQueueIndex=state.index;musicShuffleNextIndex=-1;
            musicRemoteBusy=true;await showMusicSong(song,state.index);const ticket=await apiFetch(`/api/navidrome/stream-ticket?song_id=${encodeURIComponent(song.id)}`,{method:"POST"});const stream=await ticket.json();if(!ticket.ok)throw new Error(stream.detail||"No se pudo preparar el audio.");
            audio.src=stream.url;audio.volume=Number(state.volume??0.8);audio.currentTime=Number(state.position)||0;if(state.playing)await audio.play();else audio.pause();musicRemoteBusy=false;
        } else if(state.action==="play_next") {
            musicQueue=state.queue||musicQueue;musicQueueIndex=Number(state.index??musicQueueIndex);musicShuffleNextIndex=musicQueueIndex+1<musicQueue.length?musicQueueIndex+1:-1;updateMusicNextTrack();
        } else if(state.action==="shuffle") {
            musicShuffleEnabled=Boolean(state.shuffle);localStorage.setItem("masinguilla-music-shuffle",String(musicShuffleEnabled));musicShuffleNextIndex=-1;updateMusicShuffleButton();updateMusicNextTrack();
        } else if(state.action==="pause") audio.pause();
        else if(state.action==="resume") {
            if(!audio.src&&state.queue?.[state.index]){musicQueue=state.queue;musicQueueIndex=state.index;musicShuffleNextIndex=-1;musicRemoteBusy=true;const song=musicQueue[musicQueueIndex];await showMusicSong(song,musicQueueIndex);const ticket=await apiFetch(`/api/navidrome/stream-ticket?song_id=${encodeURIComponent(song.id)}`,{method:"POST"});const stream=await ticket.json();if(!ticket.ok)throw new Error(stream.detail||"No se pudo preparar el audio.");audio.src=stream.url;audio.volume=Number(state.volume??0.8);musicRemoteBusy=false;}
            if(audio.src)await audio.play();else throw new Error("Elige una canción desde la biblioteca y vuelve a pulsar reproducir.");
        }
        else if(state.action==="stop") {audio.pause();audio.removeAttribute("src");audio.load();}
        else if(state.action==="seek"&&audio.duration)audio.currentTime=Number(state.position)||0;
        else if(state.action==="volume")audio.volume=Number(state.volume??0.8);
    } catch(error){musicRemoteBusy=false;document.getElementById("music-error").textContent=error.message;}
}

async function updateMusicRemoteStatus() {
    if(!musicTouchDevice())return;
    const status=document.getElementById("music-remote-status");
    if(!musicIsRemote()){status.textContent="Reproducción local en este dispositivo";status.classList.remove("is-connected");return;}
    try{
        const response=await apiFetch("/api/navidrome/remote"),state=await response.json();
        if(!response.ok)throw new Error(state.detail||"No se pudo consultar el reproductor.");
        musicRemotePlaying=Boolean(state.playing);
        musicRemoteQueueReady=Boolean(state.queue?.length&&Number(state.index)>=0);
        setMusicPlayState(musicRemotePlaying);
        if(state.seq===0&&musicShuffleEnabled)await musicRemoteCommand("shuffle",{enabled:true});
        else if(state.action==="shuffle"){musicShuffleEnabled=Boolean(state.shuffle);localStorage.setItem("masinguilla-music-shuffle",String(musicShuffleEnabled));musicShuffleNextIndex=-1;updateMusicShuffleButton();updateMusicNextTrack();}
        const current=state.queue?.[state.index],duration=Number(current?.duration)||0,position=Math.max(0,Number(state.position)||0);
        if(current&&duration){document.getElementById("music-current-time").textContent=musicTime(position);document.getElementById("music-seek").value=Math.min(1000,Math.round(position/duration*1000));}
        if(state.seq!==musicRemoteSeq){
            musicRemoteSeq=state.seq;
            if(["play","next","previous"].includes(state.action)&&state.queue?.[state.index]){musicQueue=state.queue;musicQueueIndex=state.index;musicShuffleNextIndex=-1;await showMusicSong(musicQueue[musicQueueIndex],musicQueueIndex);}
            if(state.action==="play_next"){musicQueue=state.queue||musicQueue;musicQueueIndex=Number(state.index??musicQueueIndex);musicShuffleNextIndex=musicQueueIndex+1<musicQueue.length?musicQueueIndex+1:-1;updateMusicNextTrack();}
            if(state.action==="stop")setText("music-next-track","Reproducción detenida");
        }
        status.textContent=state.player_online?"PC conectada · control remoto listo":"PC sin conexión · abre el Deck en la PC y activa el reproductor";
        status.classList.toggle("is-connected",Boolean(state.player_online));
    }catch(_){status.textContent="No se pudo consultar el reproductor de la PC";status.classList.remove("is-connected");}
}

async function loadMusicCollections() {
    try {
        const [playlistsResponse,starredResponse]=await Promise.all([apiFetch("/api/navidrome/playlists"),apiFetch("/api/navidrome/starred")]);
        let playlists=[];if(playlistsResponse.ok){const data=await playlistsResponse.json();playlists=data.playlists||[];const select=document.getElementById("music-playlist-select");select.replaceChildren(new Option("Elige una lista…",""));playlists.forEach(list=>select.add(new Option(`${list.name} (${list.songCount})`,list.id)));}
        if(starredResponse.ok){const data=await starredResponse.json();musicStarred=new Set((data.songs||[]).map(song=>String(song.id)));document.getElementById("music-favorite-count").textContent=data.songs?.length?`(${data.songs.length})`:"";drawMusicShelf(playlists);}
    } catch(_) { /* Funciones opcionales mientras Navidrome carga. */ }
}

function drawMusicShelf(playlists){
    const shelf=document.getElementById("music-playlist-shelf");shelf.replaceChildren();
    const favorite=document.createElement("button");favorite.className="music-playlist-card favorite-playlist-card";favorite.type="button";favorite.innerHTML="<span class='music-playlist-card-icon'>♥</span><strong>Favoritas</strong><small>Tu colección personal</small>";favorite.addEventListener("click",()=>{setMusicLibraryTab("tracks");loadMusicFavorites();});shelf.append(favorite);
    playlists.forEach(list=>{const card=document.createElement("button");card.className="music-playlist-card";card.type="button";card.innerHTML=`<span class='music-playlist-card-icon'>♫</span><strong></strong><small>${Number(list.songCount)||0} canciones</small>`;card.querySelector("strong").textContent=list.name||"Lista";card.addEventListener("click",()=>loadMusicPlaylist(list.id));shelf.append(card);});
}

async function loadMusicPlaylist(id){try{const response=await apiFetch(`/api/navidrome/playlists/${encodeURIComponent(id)}`),data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo abrir la lista.");setMusicLibraryTab("tracks");musicQueue=data.songs||[];musicQueueIndex=-1;resetMusicSequence();drawMusicSongs(musicQueue);}catch(error){document.getElementById("music-error").textContent=error.message;}}
async function loadMusicFavorites(){musicShowFavorites=true;try{const response=await apiFetch("/api/navidrome/starred"),data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudieron cargar las favoritas.");musicQueue=data.songs||[];musicQueueIndex=-1;resetMusicSequence();drawMusicSongs(musicQueue);}catch(error){document.getElementById("music-error").textContent=error.message;}}

function musicTime(seconds) {
    const value=Math.max(0,Math.floor(Number(seconds)||0));
    return `${Math.floor(value/60)}:${String(value%60).padStart(2,"0")}`;
}

async function loadMusicStatus() {
    const status=document.getElementById("music-status");
    try {
        const response=await apiFetch("/api/navidrome/status"); const data=await response.json();
        if(!response.ok||!data.configured||!data.available) throw new Error(data.detail||data.message||"Navidrome no responde.");
        status.textContent=`${data.server} ${data.version}`.trim(); status.classList.remove("integration-offline");
        document.getElementById("music-results").innerHTML="<p class='muted'>Busca una canción o pulsa Aleatorio.</p>";
    } catch(error) { status.textContent="Sin conexión";status.classList.add("integration-offline");document.getElementById("music-error").textContent=error.message; }
}

async function loadMusicSongs(url) {
    const results=document.getElementById("music-results"), errorNode=document.getElementById("music-error");
    errorNode.textContent=""; results.innerHTML="<p class='muted'>Buscando en la biblioteca…</p>";
    try {
        const response=await apiFetch(url); const data=await response.json();
        if(!response.ok) throw new Error(data.detail||"No se pudo consultar Navidrome.");
        setMusicLibraryTab("tracks");musicQueue=data.songs||[]; musicQueueIndex=-1; musicShowFavorites=false;resetMusicSequence();drawMusicSongs(musicQueue);
    } catch(error) { results.replaceChildren(); errorNode.textContent=error.message; }
}

function drawMusicSongs(songs) {
        const results=document.getElementById("music-results");results.replaceChildren();updateMusicNextTrack();
        if(!songs.length){results.innerHTML="<p class='muted'>No se encontraron canciones.</p>";return;}
        songs.forEach((song,index)=>{
            const row=document.createElement("div"); row.className="music-result";
            const art=document.createElement("span"); art.className="music-result-art"; art.textContent="♫";
            const details=document.createElement("span"); details.className="music-result-details";
            const title=document.createElement("strong"); title.textContent=song.title||"Sin título";
            const subtitle=document.createElement("span"); subtitle.textContent=[song.artist,song.album].filter(Boolean).join(" · ");
            const duration=document.createElement("span"); duration.className="music-result-duration"; duration.textContent=musicTime(song.duration);
            const play=document.createElement("button");play.type="button";play.className="music-result-play";play.innerHTML="<svg viewBox='0 0 24 24' aria-hidden='true'><path d='m8 5 12 7-12 7z'/></svg>";play.setAttribute("aria-label","Reproducir "+(song.title||"canción"));play.addEventListener("click",()=>playMusicSong(index));
            const star=document.createElement("button");star.type="button";star.className="music-result-action music-star";star.textContent=musicStarred.has(String(song.id))?"♥":"♡";star.title="Marcar como favorita";star.addEventListener("click",()=>toggleMusicStar(song,star));
            const add=document.createElement("button");add.type="button";add.className="music-result-action";add.textContent="＋";add.title="Añadir a la lista seleccionada";add.addEventListener("click",()=>addMusicSongToPlaylist(song));
            details.append(title,subtitle);row.append(play,art,details,duration,star,add);results.appendChild(row);
            if(song.coverArt) loadMusicCover(song.coverArt,art);
        });
}

async function playRandomMusicSong() {
    const errorNode=document.getElementById("music-error");errorNode.textContent="";
    try {
        const response=await apiFetch("/api/navidrome/random"),data=await response.json();
        if(!response.ok)throw new Error(data.detail||"No se pudo obtener una canción aleatoria.");
        const previousSong=musicQueue[musicQueueIndex]?.id;
        setMusicLibraryTab("tracks");
        musicQueue=data.songs||[];musicQueueIndex=-1;resetMusicSequence();drawMusicSongs(musicQueue);
        if(!musicQueue.length)throw new Error("Navidrome no devolvió canciones aleatorias.");
        const candidates=musicQueue.map((song,index)=>({song,index})).filter(item=>String(item.song.id)!==String(previousSong));
        await playMusicSong((candidates.length?candidates[Math.floor(Math.random()*candidates.length)]:{index:Math.floor(Math.random()*musicQueue.length)}).index);
    } catch(error){errorNode.textContent=error.message;}
}

async function queueRandomMusicSong(){
    const errorNode=document.getElementById("music-error");errorNode.textContent="";
    try{const response=await apiFetch("/api/navidrome/random"),data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo elegir una canción.");const choices=(data.songs||[]).filter(song=>String(song.id)!==String(musicQueue[musicQueueIndex]?.id));if(!choices.length)throw new Error("No hay otra canción disponible.");const song=choices[Math.floor(Math.random()*choices.length)];
        if(musicIsRemote()||musicIsComputerPlayer()){
            const state=await musicRemoteCommand("play_next",{song});
            if(Array.isArray(state.queue)){musicQueue=state.queue;musicQueueIndex=Number(state.index??musicQueueIndex);musicShuffleNextIndex=musicQueueIndex+1<musicQueue.length?musicQueueIndex+1:-1;setMusicLibraryTab("tracks");drawMusicSongs(musicQueue);}
        }else{
            const insertAt=Math.max(0,musicQueueIndex+1);musicQueue.splice(insertAt,0,song);musicShuffleNextIndex=insertAt;setMusicLibraryTab("tracks");drawMusicSongs(musicQueue);
        }
        errorNode.textContent=`«${song.title||"Canción"}» se reproducirá a continuación.`;
    }catch(error){errorNode.textContent=error.message;}
}

function setMusicLibraryTab(tab){
    document.querySelectorAll("[data-music-library]").forEach(button=>button.classList.toggle("is-active",button.dataset.musicLibrary===tab));
    document.getElementById("music-playlist-shelf").classList.toggle("hidden",tab!=="playlists");
    document.getElementById("music-results").classList.toggle("hidden",tab==="playlists");
    if(tab==="favorites")loadMusicFavorites();
}

function setMusicPlayState(playing){const button=document.getElementById("music-play");button.innerHTML=playing?"<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M7 5h4v14H7zm7 0h4v14h-4z'/></svg>":"<svg viewBox='0 0 24 24' aria-hidden='true'><path d='m8 5 12 7-12 7z'/></svg>";button.setAttribute("aria-label",playing?"Pausar":"Reproducir");button.title=playing?"Pausar":"Reproducir";}

async function skipMusicSong(direction) {
    if(!musicQueue.length){document.getElementById("music-error").textContent="Carga una búsqueda o una lista primero.";return;}
    let index;
    if(direction>0){
        index=musicGetNextIndex();
        if(index<0)index=0; // El botón Siguiente permite volver al inicio manualmente.
    }else if(musicShuffleEnabled&&musicShuffleHistory.length){
        index=musicShuffleHistory.pop();
    }else{
        index=(musicQueueIndex-1+musicQueue.length)%musicQueue.length;
    }
    if(direction>0&&musicQueueIndex>=0)musicShuffleHistory.push(musicQueueIndex);
    await playMusicSong(index);
}

function updateCurrentMusicActions() {
    const song=musicQueue[musicQueueIndex],button=document.getElementById("music-current-favorite");
    button.disabled=!song;
    const starred=Boolean(song&&musicStarred.has(String(song.id)));
    button.textContent=starred?"♥ Favorito":"♡ Favorito";button.classList.toggle("is-starred",starred);
}

async function showCurrentMusicLyrics() {
    const song=musicQueue[musicQueueIndex],panel=document.getElementById("music-lyrics-panel"),textNode=document.getElementById("music-lyrics-text");
    if(!song){document.getElementById("music-error").textContent="Reproduce o selecciona una canción primero.";return;}
    document.getElementById("music-lyrics-title").textContent=song.title||"Letra";textNode.textContent="Buscando letra en Navidrome…";panel.classList.remove("hidden");
    try{
        const params=new URLSearchParams({title:song.title||"",artist:song.artist||""});
        const response=await apiFetch(`/api/navidrome/lyrics/${encodeURIComponent(song.id)}?${params}`),data=await response.json();
        if(!response.ok)throw new Error(data.detail||"No se pudo consultar la letra.");
        textNode.textContent=data.available?data.lyrics:"Navidrome no tiene una letra disponible para esta canción.";
    }catch(error){textNode.textContent=error.message;}
}

async function loadMusicCover(coverId,target) {
    try {
        const response=await apiFetch(`/api/navidrome/cover/${encodeURIComponent(coverId)}?size=96`);
        if(!response.ok) return;
        const objectUrl=URL.createObjectURL(await response.blob());
        const image=document.createElement("img");image.alt="";image.src=objectUrl;target.replaceChildren(image);
    } catch(_) { /* La portada es opcional. */ }
}

async function playMusicSong(index) {
    if(index<0||index>=musicQueue.length)return;
    const song=musicQueue[index], audio=document.getElementById("music-audio"), errorNode=document.getElementById("music-error");
    if(musicQueueIndex>=0&&musicQueueIndex!==index&&musicShuffleEnabled&&musicShuffleHistory[musicShuffleHistory.length-1]!==musicQueueIndex)musicShuffleHistory.push(musicQueueIndex);
    musicQueueIndex=index;musicShuffleNextIndex=-1;errorNode.textContent="";updateMusicNextTrack();
    if(musicIsRemote()||musicIsComputerPlayer()){
        try{await musicRemoteCommand("play",{queue:musicQueue,index});await showMusicSong(song,index);setMusicPlayState(true);return;}
        catch(error){errorNode.textContent=error.message;return;}
    }
    setText("music-next-track",musicQueue[index+1]?.title||"Fin de la lista");
    document.getElementById("music-title").textContent=song.title||"Sin título";
    document.getElementById("music-artist").textContent=[song.artist,song.album].filter(Boolean).join(" · ");
    const cover=document.getElementById("music-cover");
    if(musicCoverObjectUrl)URL.revokeObjectURL(musicCoverObjectUrl);
    cover.hidden=true;musicCoverObjectUrl="";
    if(song.coverArt){try{const response=await apiFetch(`/api/navidrome/cover/${encodeURIComponent(song.coverArt)}?size=512`);if(response.ok){musicCoverObjectUrl=URL.createObjectURL(await response.blob());cover.src=musicCoverObjectUrl;cover.hidden=false;}}catch(_) {}}
    updateCurrentMusicActions();
    try {
        const response=await apiFetch(`/api/navidrome/stream-ticket?song_id=${encodeURIComponent(song.id)}`,{method:"POST"});
        const data=await response.json();if(!response.ok)throw new Error(data.detail||"Navidrome no pudo preparar la reproducción.");
        audio.src=data.url;await audio.play();setMusicPlayState(true);
        document.getElementById("music-duration").textContent=musicTime(song.duration);
        document.querySelectorAll(".music-result").forEach((row,rowIndex)=>row.classList.toggle("is-playing",rowIndex===index));
    } catch(error){errorNode.textContent=error.message;setMusicPlayState(false);}
}

async function showMusicSong(song,index) {
    updateMusicNextTrack();setText("music-title",song.title||"Sin título");setText("music-artist",[song.artist,song.album].filter(Boolean).join(" · "));
    document.getElementById("music-duration").textContent=musicTime(song.duration);document.getElementById("music-duration").dataset.seconds=Number(song.duration)||0;
    const cover=document.getElementById("music-cover");if(musicCoverObjectUrl)URL.revokeObjectURL(musicCoverObjectUrl);cover.hidden=true;musicCoverObjectUrl="";
    if(song.coverArt){try{const response=await apiFetch(`/api/navidrome/cover/${encodeURIComponent(song.coverArt)}?size=512`);if(response.ok){musicCoverObjectUrl=URL.createObjectURL(await response.blob());cover.src=musicCoverObjectUrl;cover.hidden=false;}}catch(_) {}}
    updateCurrentMusicActions();
}

async function toggleMusicStar(song,button) {
    const starred=!musicStarred.has(String(song.id));
    try{const response=await apiFetch("/api/navidrome/star",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({song_id:song.id,starred})});const data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo guardar el favorito.");starred?musicStarred.add(String(song.id)):musicStarred.delete(String(song.id));button.textContent=button.id==="music-current-favorite"?(starred?"♥ Favorito":"♡ Favorito"):(starred?"♥":"♡");button.classList.toggle("is-starred",starred);await loadMusicCollections();if(document.querySelector('[data-music-library="favorites"].is-active'))await loadMusicFavorites();}
    catch(error){document.getElementById("music-error").textContent=error.message;}
}

async function addMusicSongToPlaylist(song) {
    const select=document.getElementById("music-playlist-select"),id=select.value;if(!id){document.getElementById("music-error").textContent="Selecciona una lista o crea una nueva.";return;}
    try{const response=await apiFetch(`/api/navidrome/playlists/${encodeURIComponent(id)}/add`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({song_id:song.id})});const data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo añadir a la lista.");document.getElementById("music-error").textContent=`Añadida a «${select.selectedOptions[0].textContent.replace(/ \\(\\d+\\)$/,'')}».`;}
    catch(error){document.getElementById("music-error").textContent=error.message;}
}

function setupMusicPlayer() {
    const audio=document.getElementById("music-audio");
    document.getElementById("music-search-form").addEventListener("submit",event=>{event.preventDefault();const query=document.getElementById("music-search-input").value.trim();if(query.length>=2)loadMusicSongs("/api/navidrome/search?q="+encodeURIComponent(query));});
    document.getElementById("music-play").addEventListener("click",async()=>{
        try{
            if(musicIsRemote()||musicIsComputerPlayer()){
                if(musicRemotePlaying){await musicRemoteCommand("pause");}
                else if(musicRemoteQueueReady){await musicRemoteCommand("resume");}
                else if(musicQueue.length){await playMusicSong(musicQueueIndex>=0?musicQueueIndex:(musicShuffleEnabled?musicGetNextIndex():0));}
                else await playRandomMusicSong();
                return;
            }
            if(!audio.src){if(musicQueue.length)await playMusicSong(musicQueueIndex>=0?musicQueueIndex:(musicShuffleEnabled?musicGetNextIndex():0));else await playRandomMusicSong();return;}
            if(audio.paused)await audio.play();else audio.pause();
        }catch(error){document.getElementById("music-error").textContent=error.message;}
    });
    document.getElementById("music-previous").addEventListener("click",()=>skipMusicSong(-1));
    document.getElementById("music-next").addEventListener("click",()=>skipMusicSong(1));
    document.getElementById("music-volume").addEventListener("change",event=>{const volume=Number(event.target.value);localStorage.setItem("masinguilla-music-volume",event.target.value);if(musicIsRemote()||musicIsComputerPlayer())musicRemoteCommand("volume",{volume}).catch(e=>document.getElementById("music-error").textContent=e.message);else audio.volume=volume;});
    audio.volume=Number(localStorage.getItem("masinguilla-music-volume")||0.8);
    document.getElementById("music-volume").value=audio.volume;
    document.getElementById("music-seek").addEventListener("change",event=>{if(musicIsRemote()||musicIsComputerPlayer()){musicRemoteCommand("seek",{position:Math.floor(Number(event.target.value)/1000*(Number(document.getElementById("music-duration").dataset.seconds)||0))}).catch(e=>document.getElementById("music-error").textContent=e.message);}else if(audio.duration)audio.currentTime=(Number(event.target.value)/1000)*audio.duration;});
    audio.addEventListener("timeupdate",()=>{if(audio.duration){document.getElementById("music-seek").value=Math.round(audio.currentTime/audio.duration*1000);document.getElementById("music-current-time").textContent=musicTime(audio.currentTime);document.getElementById("music-duration").textContent=musicTime(audio.duration);document.getElementById("music-duration").dataset.seconds=audio.duration;}});
    audio.addEventListener("play",()=>setMusicPlayState(true));
    audio.addEventListener("pause",()=>setMusicPlayState(false));
    audio.addEventListener("ended",()=>{
        const nextIndex=musicGetNextIndex();
        if(musicIsComputerPlayer()){
            if(nextIndex>=0)musicRemoteCommand("play",{queue:musicQueue,index:nextIndex}).catch(error=>document.getElementById("music-error").textContent=error.message);
            else musicRemoteCommand("stop").catch(error=>document.getElementById("music-error").textContent=error.message);
        }else if(nextIndex>=0)playMusicSong(nextIndex);
        else setMusicPlayState(false);
    });
    audio.addEventListener("error",()=>{if(audio.currentSrc)document.getElementById("music-error").textContent="No se pudo reproducir el audio. Revisa la conexión de Navidrome.";});
    const playerToggle=document.getElementById("music-player-enable"),outputToggle=document.getElementById("music-output-toggle"),outputSelect=document.getElementById("music-output-select");
    const storedOutput=localStorage.getItem("masinguilla-music-output-v3");outputSelect.value=storedOutput||(musicTouchDevice()?"computer":"device");
    const refreshMusicModes=()=>{playerToggle.textContent=musicIsComputerPlayer()?"PC lista para reproducir ✓":"Activar reproductor de esta PC";outputToggle.textContent=musicIsComputerPlayer()?"Reproductor PC activo":(musicIsRemote()?"Control remoto · PC":"Reproducción local");};
    outputSelect.addEventListener("change",async()=>{
        const wasRemote=musicIsRemote();localStorage.setItem("masinguilla-music-output-v3",outputSelect.value);const nowRemote=musicIsRemote();refreshMusicModes();updateMusicRemoteStatus();
        if(nowRemote&&!wasRemote&&musicQueue.length){
            try{await musicRemoteCommand("play",{queue:musicQueue,index:Math.max(0,musicQueueIndex)});audio.pause();setMusicPlayState(true);document.getElementById("music-error").textContent="La reproducción continúa en la PC.";}
            catch(error){document.getElementById("music-error").textContent=error.message;}
        }else if(!nowRemote&&wasRemote){
            try{await musicRemoteCommand("pause");}catch(_){}
            if(musicQueue.length)await playMusicSong(Math.max(0,musicQueueIndex));
        }
    });
    playerToggle.addEventListener("click",async()=>{const enabling=!musicIsComputerPlayer();localStorage.setItem("masinguilla-computer-player",enabling?"true":"false");refreshMusicModes();musicRemoteSeq=-1;if(enabling&&!audio.paused&&musicQueue.length){try{await musicRemoteCommand("play",{queue:musicQueue,index:Math.max(0,musicQueueIndex)});}catch(error){document.getElementById("music-error").textContent=error.message;}}musicRemotePoll();});
    document.getElementById("music-playlist-create").addEventListener("click",async()=>{const name=prompt("Nombre de la nueva lista de reproducción:");if(!name?.trim())return;try{const response=await apiFetch("/api/navidrome/playlists",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:name.trim()})});const data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo crear la lista.");await loadMusicCollections();document.getElementById("music-playlist-select").value=data.id||"";}catch(error){document.getElementById("music-error").textContent=error.message;}});
    document.getElementById("music-current-favorite").addEventListener("click",()=>{const song=musicQueue[musicQueueIndex];if(!song){document.getElementById("music-error").textContent="Reproduce o selecciona una canción primero.";return;}toggleMusicStar(song,document.getElementById("music-current-favorite"));});
    document.getElementById("music-add-current-playlist").addEventListener("click",()=>{const song=musicQueue[musicQueueIndex];if(!song){document.getElementById("music-error").textContent="Reproduce o selecciona una canción primero.";return;}addMusicSongToPlaylist(song);});
    document.getElementById("music-lyrics").addEventListener("click",showCurrentMusicLyrics);
    document.getElementById("music-lyrics-close").addEventListener("click",()=>document.getElementById("music-lyrics-panel").classList.add("hidden"));
    document.querySelectorAll("[data-music-library]").forEach(button=>button.addEventListener("click",()=>setMusicLibraryTab(button.dataset.musicLibrary)));
    document.getElementById("music-shuffle").addEventListener("click",toggleMusicShuffle);
    document.getElementById("music-play-next").addEventListener("click",queueRandomMusicSong);
    document.getElementById("music-play-random").addEventListener("click",playRandomMusicSong);
    playerToggle.hidden=musicTouchDevice();
    refreshMusicModes();updateMusicShuffleButton();updateMusicNextTrack();loadMusicCollections();loadMusicStatus();setInterval(musicRemotePoll,900);updateMusicRemoteStatus();setInterval(updateMusicRemoteStatus,2500);
}

function setupTimers() {
    let context=null;const audioContext=()=>{if(!context){const Ctx=window.AudioContext||window.webkitAudioContext;if(Ctx)context=new Ctx();}return context;};
    const patterns={bell:[880,1175,880],digital:[660,880,1046],soft:[523,659,784],pulse:[440,440,880,440]};
    const playTone=async tone=>{const ctx=audioContext();if(!ctx)return;if(ctx.state==="suspended")await ctx.resume();const notes=patterns[tone]||patterns.bell;notes.forEach((frequency,index)=>{const at=ctx.currentTime+index*.23,osc=ctx.createOscillator(),gain=ctx.createGain();osc.type=tone==="soft"?"sine":"triangle";osc.frequency.value=frequency;gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.16,at+.025);gain.gain.exponentialRampToValueAtTime(.0001,at+.19);osc.connect(gain);gain.connect(ctx.destination);osc.start(at);osc.stop(at+.2);});if(navigator.vibrate)navigator.vibrate([180,90,180]);};
    const todayKey=()=>localDateKey(new Date());
    let watchStart=Number(localStorage.getItem("masinguilla-watch-start")||0),watchElapsed=Number(localStorage.getItem("masinguilla-watch-elapsed")||0),watchRunning=!!watchStart;
    const watchButton=document.getElementById("stopwatch-toggle"),watchDisplay=document.getElementById("stopwatch-display");
    const formatWatch=ms=>{const tenth=Math.floor(ms/100);return `${String(Math.floor(tenth/600)).padStart(2,"0")}:${String(Math.floor(tenth/10)%60).padStart(2,"0")}.${tenth%10}`;};
    const renderWatch=()=>watchDisplay.textContent=formatWatch(watchElapsed+(watchRunning?Date.now()-watchStart:0));
    watchButton.textContent=watchRunning?"Pausar":"Iniciar";
    watchButton.addEventListener("click",()=>{if(watchRunning){watchElapsed+=Date.now()-watchStart;watchStart=0;watchRunning=false;}else{watchStart=Date.now();watchRunning=true;}localStorage.setItem("masinguilla-watch-start",String(watchStart));localStorage.setItem("masinguilla-watch-elapsed",String(watchElapsed));watchButton.textContent=watchRunning?"Pausar":"Continuar";renderWatch();});
    document.getElementById("stopwatch-reset").addEventListener("click",()=>{watchStart=0;watchElapsed=0;watchRunning=false;localStorage.removeItem("masinguilla-watch-start");localStorage.setItem("masinguilla-watch-elapsed","0");watchButton.textContent="Iniciar";renderWatch();});

    const minutesInput=document.getElementById("timer-minutes"),secondsInput=document.getElementById("timer-seconds"),timerDisplay=document.getElementById("timer-display"),timerToggle=document.getElementById("timer-toggle"),timerTone=document.getElementById("timer-tone");
    timerTone.value=localStorage.getItem("masinguilla-timer-tone")||"digital";timerTone.addEventListener("change",()=>localStorage.setItem("masinguilla-timer-tone",timerTone.value));document.getElementById("timer-preview").addEventListener("click",()=>playTone(timerTone.value));
    let endAt=Number(localStorage.getItem("masinguilla-timer-end")||0),savedRemaining=localStorage.getItem("masinguilla-timer-remaining"),remaining=savedRemaining===null?0:Number(savedRemaining),finished=false;
    if(savedRemaining==="0"){localStorage.removeItem("masinguilla-timer-remaining");savedRemaining=null;remaining=0;}
    const configuredSeconds=()=>Math.max(0,Math.min(999,Number(minutesInput.value)||0))*60+Math.max(0,Math.min(59,Number(secondsInput.value)||0));
    const formatTimer=value=>`${String(Math.floor(value/60)).padStart(2,"0")}:${String(value%60).padStart(2,"0")}`;
    const renderTimer=()=>{const value=endAt?Math.max(0,Math.ceil((endAt-Date.now())/1000)):(finished?0:(savedRemaining!==null?remaining:configuredSeconds()));timerDisplay.textContent=formatTimer(value);if(endAt&&value===0){endAt=0;remaining=0;finished=true;localStorage.removeItem("masinguilla-timer-end");localStorage.removeItem("masinguilla-timer-remaining");timerToggle.textContent="Terminado";timerToggle.disabled=true;timerDisplay.classList.add("timer-finished");playTone(timerTone.value);}};
    minutesInput.addEventListener("input",()=>{if(!endAt&&savedRemaining===null)renderTimer();});secondsInput.addEventListener("input",()=>{if(!endAt&&savedRemaining===null)renderTimer();});
    timerToggle.addEventListener("click",async()=>{if(endAt){remaining=Math.max(0,Math.ceil((endAt-Date.now())/1000));endAt=0;localStorage.removeItem("masinguilla-timer-end");localStorage.setItem("masinguilla-timer-remaining",String(remaining));savedRemaining=String(remaining);timerToggle.textContent="Continuar";}else{const duration=savedRemaining===null?configuredSeconds():remaining;if(duration<1){timerDisplay.textContent="Indica un tiempo";return;}await audioContext()?.resume();endAt=Date.now()+duration*1000;remaining=0;finished=false;localStorage.setItem("masinguilla-timer-end",String(endAt));localStorage.removeItem("masinguilla-timer-remaining");savedRemaining=null;timerToggle.disabled=false;timerToggle.textContent="Pausar";timerDisplay.classList.remove("timer-finished");}renderTimer();});
    document.getElementById("timer-reset").addEventListener("click",()=>{endAt=0;remaining=0;savedRemaining=null;finished=false;localStorage.removeItem("masinguilla-timer-end");localStorage.removeItem("masinguilla-timer-remaining");timerToggle.disabled=false;timerToggle.textContent="Iniciar";timerDisplay.classList.remove("timer-finished");renderTimer();});
    if(endAt)timerToggle.textContent="Pausar";else if(savedRemaining!==null)timerToggle.textContent="Continuar";renderWatch();renderTimer();

    const alarmTime=document.getElementById("alarm-time"),alarmTone=document.getElementById("alarm-tone"),alarmToggle=document.getElementById("alarm-toggle"),alarmStatus=document.getElementById("alarm-status"),keepTomorrow=document.getElementById("alarm-keep-tomorrow");
    let alarmTimeValue=localStorage.getItem("masinguilla-alarm-time")||"07:00",alarmEnabled=localStorage.getItem("masinguilla-alarm-enabled")==="true",alarmDays=[];try{alarmDays=JSON.parse(localStorage.getItem("masinguilla-alarm-days")||"[1,2,3,4,5]");}catch{alarmDays=[1,2,3,4,5];}let alarmTomorrow=localStorage.getItem("masinguilla-alarm-tomorrow")||"",lastAlarmDate=localStorage.getItem("masinguilla-alarm-last")||"";
    alarmTime.value=alarmTimeValue;alarmTone.value=localStorage.getItem("masinguilla-alarm-tone")||"bell";keepTomorrow.checked=localStorage.getItem("masinguilla-alarm-keep-tomorrow")==="true";
    document.querySelectorAll("[data-alarm-day]").forEach(box=>{box.checked=alarmDays.includes(Number(box.value));box.addEventListener("change",()=>{alarmDays=[...document.querySelectorAll("[data-alarm-day]:checked")].map(item=>Number(item.value));localStorage.setItem("masinguilla-alarm-days",JSON.stringify(alarmDays));renderAlarm();});});
    function renderAlarm(){const dayNames=["D","L","M","X","J","V","S"],days=[...document.querySelectorAll("[data-alarm-day]:checked")].map(box=>dayNames[Number(box.value)]).join(" ");alarmToggle.textContent=alarmEnabled?"Desactivar alarma":"Activar alarma";alarmStatus.textContent=alarmEnabled?`Activa ${alarmTimeValue} · ${days||"elige los días"}. El navegador debe permanecer abierto.`:alarmTomorrow?`Desactivada; sonará mañana una vez a las ${alarmTimeValue}.`:"Alarma desactivada.";}
    alarmTime.addEventListener("change",()=>{alarmTimeValue=alarmTime.value;localStorage.setItem("masinguilla-alarm-time",alarmTimeValue);renderAlarm();});alarmTone.addEventListener("change",()=>localStorage.setItem("masinguilla-alarm-tone",alarmTone.value));keepTomorrow.addEventListener("change",()=>localStorage.setItem("masinguilla-alarm-keep-tomorrow",String(keepTomorrow.checked)));document.getElementById("alarm-preview").addEventListener("click",()=>playTone(alarmTone.value));
    alarmToggle.addEventListener("click",async()=>{if(alarmEnabled){alarmEnabled=false;if(keepTomorrow.checked){const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1);alarmTomorrow=localDateKey(tomorrow);localStorage.setItem("masinguilla-alarm-tomorrow",alarmTomorrow);}}else{alarmEnabled=true;alarmTomorrow="";localStorage.removeItem("masinguilla-alarm-tomorrow");await audioContext()?.resume();}localStorage.setItem("masinguilla-alarm-enabled",String(alarmEnabled));renderAlarm();});renderAlarm();
    const checkAlarm=()=>{const now=new Date(),today=todayKey(),clock=`${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`,once=alarmTomorrow===today,repeats=alarmEnabled&&alarmDays.includes(now.getDay());if((once||repeats)&&clock===alarmTimeValue&&lastAlarmDate!==today){lastAlarmDate=today;localStorage.setItem("masinguilla-alarm-last",today);if(once){alarmTomorrow="";localStorage.removeItem("masinguilla-alarm-tomorrow");}alarmStatus.textContent=`Alarma sonando · ${alarmTimeValue}`;playTone(alarmTone.value);}};
    window.setInterval(()=>{if(watchRunning)renderWatch();renderTimer();checkAlarm();},250);
}

function localDateKey(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;}

let plannerMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1),plannerSelectedDate=localDateKey(new Date()),plannerItems=[];

async function loadPlannerMonth(){
    const start=localDateKey(plannerMonth),last=new Date(plannerMonth.getFullYear(),plannerMonth.getMonth()+1,0),end=localDateKey(last);
    try{const response=await apiFetch(`/api/planner?start=${start}&end=${end}`);const data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo cargar el calendario.");plannerItems=data;document.getElementById("calendar-note-status").textContent="Tus tareas y notas se guardan en la base de datos del servidor.";}
    catch(error){plannerItems=[];document.getElementById("calendar-note-status").textContent=error.message;}
    renderPlannerCalendar();
}

function renderPlannerCalendar(){
    const grid=document.getElementById("calendar-grid");if(!grid)return;
    grid.replaceChildren();document.getElementById("calendar-month").textContent=plannerMonth.toLocaleDateString("es-ES",{month:"long",year:"numeric"});
    ["L","M","X","J","V","S","D"].forEach(label=>{const header=document.createElement("span");header.className="calendar-weekday";header.textContent=label;grid.appendChild(header);});
    const offset=(plannerMonth.getDay()+6)%7,count=new Date(plannerMonth.getFullYear(),plannerMonth.getMonth()+1,0).getDate();
    for(let index=0;index<42;index++){const day=index-offset+1,cell=document.createElement(day>0&&day<=count?"button":"span");cell.className="calendar-day";if(day<1||day>count){cell.classList.add("empty");grid.appendChild(cell);continue;}cell.type="button";const value=new Date(plannerMonth.getFullYear(),plannerMonth.getMonth(),day),key=localDateKey(value),items=plannerItems.filter(item=>item.entry_date===key);cell.textContent=String(day);cell.classList.toggle("selected",key===plannerSelectedDate);cell.classList.toggle("today",key===localDateKey(new Date()));cell.classList.toggle("has-note",items.length>0);cell.title=items.length?`${items.length} tarea(s) o nota(s)`:"Sin entradas";cell.addEventListener("click",()=>{plannerSelectedDate=key;renderPlannerCalendar();renderPlannerDay();});grid.appendChild(cell);}
    renderPlannerDay();
}

function renderPlannerDay(){
    const selected=new Date(`${plannerSelectedDate}T12:00:00`);document.getElementById("selected-date-label").textContent=selected.toLocaleDateString("es-ES",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
    const list=document.getElementById("calendar-entry-list");list.replaceChildren();const items=plannerItems.filter(item=>item.entry_date===plannerSelectedDate);
    if(!items.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="No hay tareas ni notas para este día.";list.appendChild(empty);return;}
    items.forEach(item=>{const row=document.createElement("div");row.className="calendar-entry";const done=document.createElement("input");done.type="checkbox";done.checked=item.completed;done.disabled=item.kind==="note";done.setAttribute("aria-label","Marcar como completada");done.addEventListener("change",async()=>{const response=await apiFetch(`/api/planner/${item.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({completed:done.checked})});if(response.ok)loadPlannerMonth();else done.checked=!done.checked;});const title=document.createElement("span");title.textContent=item.title;title.classList.toggle("entry-completed",item.completed);const tag=document.createElement("small");tag.textContent=item.kind==="note"?"NOTA":"TAREA";const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.setAttribute("aria-label","Eliminar entrada");remove.addEventListener("click",async()=>{const response=await apiFetch(`/api/planner/${item.id}`,{method:"DELETE"});if(response.ok)loadPlannerMonth();});row.append(done,title,tag,remove);list.appendChild(row);});
}

function setupCalendar(){
    const form=document.getElementById("calendar-entry-form");
    form.addEventListener("submit",async event=>{event.preventDefault();const title=document.getElementById("calendar-entry-title"),kind=document.getElementById("calendar-entry-kind"),status=document.getElementById("calendar-note-status");try{const response=await apiFetch("/api/planner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({entry_date:plannerSelectedDate,title:title.value,kind:kind.value})});const data=await response.json();if(!response.ok)throw new Error(data.detail||"No se pudo guardar.");title.value="";await loadPlannerMonth();}catch(error){status.textContent=error.message;}});
    document.getElementById("calendar-prev").addEventListener("click",()=>{plannerMonth=new Date(plannerMonth.getFullYear(),plannerMonth.getMonth()-1,1);plannerSelectedDate=localDateKey(plannerMonth);loadPlannerMonth();});document.getElementById("calendar-next").addEventListener("click",()=>{plannerMonth=new Date(plannerMonth.getFullYear(),plannerMonth.getMonth()+1,1);plannerSelectedDate=localDateKey(plannerMonth);loadPlannerMonth();});
    loadPlannerMonth();
}

function setupServiceLinks(){
    [["nextcloud","Nextcloud"],["dns","DNS"],["proxy","proxy inverso"]].forEach(([key,label])=>{const input=document.getElementById(`${key}-url`),save=document.getElementById(`save-${key}-url`),link=document.getElementById(`${key}-open`),status=document.getElementById(`${key}-status`);const storageKey=`masinguilla-service-url-${key}`;const stored=localStorage.getItem(storageKey);if(stored)input.value=stored;const refresh=()=>{const value=input.value.trim();if(!value){link.classList.add("hidden");if(status)status.textContent=`Guarda la dirección de ${label} para abrirlo.`;return;}link.href=value;link.classList.remove("hidden");if(status)status.textContent=`Dirección guardada. Pulsa «Abrir ${label}» para entrar.`;};save.addEventListener("click",()=>{const value=input.value.trim();try{const parsed=new URL(value);if(!["http:","https:"].includes(parsed.protocol))throw new Error();localStorage.setItem(storageKey,parsed.href.replace(/\/$/,""));input.value=parsed.href.replace(/\/$/,"");refresh();}catch(_){if(status)status.textContent="Escribe una dirección completa, por ejemplo http://192.168.1.8:8080";}});input.addEventListener("change",refresh);refresh();});
}

function openMetricDetail(metric) {
    const definition = metricDetails[metric];
    const points = metricHistory[metric];
    if (!definition || !points.length) return;
    activeMetric = metric;
    const values = points.map(point => point.value);
    const current = values[values.length - 1];
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    document.getElementById("detail-title").textContent = definition.title;
    document.getElementById("detail-summary").textContent =
        "Uso actual: " + current.toFixed(1) + "% · " + (definition.meta || "") +
        " · Gráfica de los últimos " + Math.max(1, Math.round(points.length * 2 / 60)) + " min";
    document.getElementById("detail-min").textContent = "Mínimo: " + Math.min(...values).toFixed(1) + "%";
    document.getElementById("detail-max").textContent = "Máximo: " + Math.max(...values).toFixed(1) + "%";
    document.getElementById("detail-average").textContent = "Promedio: " + average.toFixed(1) + "%";
    drawLineGraph(document.getElementById("detail-chart"), points);
    document.getElementById("metric-detail-modal").classList.remove("hidden");
}

function setupMetricDetails() {
    document.querySelectorAll(".metric-card[data-metric]").forEach(card => {
        const open = () => openMetricDetail(card.dataset.metric);
        card.addEventListener("click", open);
        card.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                open();
            }
        });
    });
    const modal = document.getElementById("metric-detail-modal");
    document.getElementById("close-detail-modal").addEventListener("click", () => {
        modal.classList.add("hidden");
        activeMetric = null;
    });
    modal.addEventListener("click", event => {
        if (event.target === modal) {
            modal.classList.add("hidden");
            activeMetric = null;
        }
    });
}

function formatPorts(ports) {
    const labels = [];
    Object.entries(ports).forEach(([containerPort, bindings]) => {
        (bindings || []).forEach(binding => {
            labels.push((binding.HostIp || "0.0.0.0") + ":" + binding.HostPort + " → " + containerPort);
        });
    });
    return labels.length ? labels.join(" · ") : "Sin puertos publicados";
}

async function loadDockerContainers() {
    const container = document.getElementById("docker-containers-container");
    if (!container) return;
    container.innerHTML = "<p class='docker-empty'>Consultando Docker…</p>";

    try {
        const response = await apiFetch("/api/docker/containers");
        if (!response.ok) throw new Error("No se pudo cargar la lista de contenedores.");
        const containers = await response.json();
        container.innerHTML = "";
        document.getElementById("docker-container-summary").textContent=`${containers.length} contenedores`;
        if (!containers.length) {
            container.innerHTML = "<p class='docker-empty'>No hay contenedores en este servidor.</p>";
            return;
        }

        containers.forEach(item => {
            const card = document.createElement("article");
            card.className = "docker-container-card";
            const heading = document.createElement("div");
            heading.className = "docker-container-heading";
            const title = document.createElement("h3");
            title.textContent = item.name;
            const status = document.createElement("span");
            status.className = "docker-status";
            status.textContent = item.state.toUpperCase();
            heading.append(title, status);

            const image = document.createElement("p");
            image.textContent = "Imagen: " + item.image;
            const ports = document.createElement("p");
            ports.textContent = "Puertos: " + formatPorts(item.ports);
            const actions = document.createElement("div");
            actions.className = "docker-actions";
            const availableActions = [["start", "INICIAR"], ["stop", "DETENER"], ["restart", "REINICIAR"]];

            availableActions.forEach(([action, label]) => {
                const button = document.createElement("button");
                button.textContent = label;
                button.disabled=(action==="start"&&item.state==="running")||(action!=="start"&&item.state!=="running");
                if (action === "stop") button.classList.add("stop-container");
                button.addEventListener("click", async () => {
                    if (action !== "start" && !window.confirm(label + " el contenedor " + item.name + "?")) return;
                    actions.querySelectorAll("button").forEach(control => control.disabled = true);
                    try {
                        const result = await apiFetch(
                            "/api/docker/containers/" + encodeURIComponent(item.id) + "/" + action,
                            { method: "POST" }
                        );
                        if (!result.ok) throw new Error("Docker no pudo completar la acción.");
                        await Promise.all([loadDockerContainers(),loadStacks()]);
                    } catch (error) {
                        window.alert(error.message);
                        actions.querySelectorAll("button").forEach(control => control.disabled = false);
                    }
                });
                actions.appendChild(button);
            });

            card.append(heading, image, ports, actions);
            container.appendChild(card);
        });
    } catch (error) {
        container.innerHTML = "";
        document.getElementById("docker-container-summary").textContent="No disponible";
        const message = document.createElement("p");
        message.className = "docker-error";
        message.textContent = error.message;
        container.appendChild(message);
    }
}

/* ==========================================
   6. CERRAR VENTANA DOCKER
========================================== */

function setupDockerModal() {
    const dockerModal = document.getElementById("docker-modal");
    const closeDockerModal = document.getElementById("close-docker-modal");

    if (!dockerModal || !closeDockerModal) {
        console.error("No se encontró la ventana o el botón de cierre Docker.");
        return;
    }

    closeDockerModal.addEventListener("click", () => {
        dockerModal.classList.add("hidden");
    });
}


/* ==========================================
   6. INICIAR APLICACIÓN
========================================== */

document.addEventListener("DOMContentLoaded", () => {
    setupLogin();
    setupPagesAndWidgetCatalog();
    setupEditMode();
    setupMetricDetails();
    setupTimers();
    setupCalendar();
    setupHomeAssistantFavorites();
    setupMusicPlayer();
    loadHomeAssistant();
    loadSystemMetrics();
    updateClock();
    window.setInterval(updateClock,1000);
    window.setInterval(loadSystemMetrics,2500);
    window.setInterval(()=>{const page=document.querySelector(".page-tab.active")?.dataset.pageTarget;if(page==="docker"){loadStacks();loadDockerContainers();}else if(page==="network")loadTailscale();else if(page==="homeassistant")loadHomeAssistant();else if(page==="media"){loadJellyfinNowPlaying();loadTeamSpeakStatus();loadTeamSpeakBot();}else if(page==="infrastructure")loadInfrastructureStatus();},20000);
});
