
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
        dashboardAuthorization = "Basic " + btoa(username + ":" + password);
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

    if (!editButton) return;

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
    const history = metricHistory[prefix];
    history.push({ time: Date.now(), value: percent });
    if (history.length > 60) history.shift();
    drawLineGraph(document.getElementById(prefix + "-chart"), history);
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
        document.getElementById("hostname-value").textContent = metrics.hostname;
        document.getElementById("uptime-value").textContent = "Tiempo activo: " + formatUptime(metrics.uptime_seconds);
        document.getElementById("load-value").textContent =
            "Carga (1/5/15 min): " + metrics.load_average.map(value => value.toFixed(2)).join(" / ");
        document.getElementById("metrics-updated").textContent =
            "Actualizado " + new Date(metrics.updated_at * 1000).toLocaleTimeString();
        const detailModal = document.getElementById("metric-detail-modal");
        if (activeMetric && !detailModal.classList.contains("hidden")) {
            openMetricDetail(activeMetric);
        }
        if (connection) document.getElementById("connection-label").textContent = "SISTEMA EN LÍNEA";
        document.body.classList.remove("server-offline");
    } catch (error) {
        if (connection) document.getElementById("connection-label").textContent = "SIN CONEXIÓN";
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
    document.getElementById("widget-clock-time").textContent = timeText;
    document.getElementById("widget-clock-date").textContent = dateText;
    const hour=now.getHours()%12,minute=now.getMinutes(),second=now.getSeconds();
    const hourHand=document.getElementById("analog-hour-hand"),minuteHand=document.getElementById("analog-minute-hand"),secondHand=document.getElementById("analog-second-hand");
    if(hourHand)hourHand.style.transform=`translateX(-50%) rotate(${hour*30+minute*.5}deg)`;
    if(minuteHand)minuteHand.style.transform=`translateX(-50%) rotate(${minute*6+second*.1}deg)`;
    if(secondHand)secondHand.style.transform=`translateX(-50%) rotate(${second*6}deg)`;
}

async function loadTeamSpeakStatus() {
    const card = document.querySelector(".teamspeak-card");
    try {
        const response = await apiFetch("/api/teamspeak");
        if (!response.ok) throw new Error("No se pudo consultar TeamSpeak.");
        const status = await response.json();
        if (!status.available) {
            document.getElementById("teamspeak-count").textContent = "—";
            document.getElementById("teamspeak-detail").textContent = status.message;
            document.getElementById("teamspeak-updated").textContent = "";
            document.getElementById("media-teamspeak-title").textContent = "TeamSpeak no disponible";
            document.getElementById("media-teamspeak-detail").textContent = status.message;
            card.classList.add("is-offline");
            return;
        }

        document.getElementById("teamspeak-count").textContent =
            status.clients + (status.clients === 1 ? " conectado" : " conectados");
        document.getElementById("teamspeak-detail").textContent =
            status.server_name + (status.max_clients ? " · " + status.max_clients + " plazas" : "");
        document.getElementById("teamspeak-updated").textContent =
            "Actualizado " + new Date().toLocaleTimeString();
        const bot=status.excluded_clients||[];
        document.getElementById("media-teamspeak-title").textContent=bot.length?"Bot de música conectado":"Bot de música desconectado";
        document.getElementById("media-teamspeak-detail").textContent=bot.length?bot.map(client=>client.nickname).join(" · ")+" · Usuarios de voz: "+status.clients:"El contador requiere configurar el apodo/UID del bot en el servidor.";
        card.classList.remove("is-offline");
    } catch (error) {
        document.getElementById("teamspeak-count").textContent = "—";
        document.getElementById("teamspeak-detail").textContent = error.message;
        document.getElementById("media-teamspeak-title").textContent="TeamSpeak no disponible";
        document.getElementById("media-teamspeak-detail").textContent=error.message;
        card.classList.add("is-offline");
    }
}

async function loadNavidromeNowPlaying() {
    const target=document.getElementById("navidrome-server-playing");if(!target)return;
    try {
        const response=await apiFetch("/api/navidrome/now-playing");const data=await response.json();
        if(!response.ok)throw new Error(data.detail||"No se pudo leer la reproducción de Navidrome.");
        target.replaceChildren();
        if(!data.sessions?.length){target.textContent="No hay reproducción activa en otros clientes.";return;}
        data.sessions.forEach(item=>{const line=document.createElement("p");line.textContent=`${item.title||"Canción"} · ${item.artist||""} · ${item.playerName||item.username||"Dispositivo"}`;target.appendChild(line);});
    } catch(error){target.textContent=error.message;}
}

async function loadJellyfinNowPlaying() {
    try {
        const response=await apiFetch("/api/jellyfin/now-playing");const data=await response.json();
        const title=document.getElementById("jellyfin-title"),detail=document.getElementById("jellyfin-detail");
        if(!response.ok||data.available===false){title.textContent="Jellyfin no disponible";detail.textContent=data.message||data.detail||"Revisa la conexión.";return;}
        if(!data.configured){title.textContent="Configura Jellyfin";detail.textContent=data.message;return;}
        if(!data.sessions.length){title.textContent="Nada se está reproduciendo";detail.textContent="Cuando Jellyfin reproduzca una película o episodio aparecerá aquí.";return;}
        title.textContent=data.sessions.map(item=>item.title).join(" · ");
        detail.textContent=data.sessions.map(item=>`${item.user||"Usuario"} · ${item.device||"Dispositivo"}${item.paused?" · En pausa":" · Reproduciendo"}${item.series?" · "+item.series:""}`).join("\n");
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

    move(".welcome","home"); move(".shortcuts-section","home"); move(".monitor-section","home");
    const widgetSection=document.querySelector(".smart-widgets-section");
    const widgetHeading=widgetSection?.querySelector(".smart-widgets-heading");
    const sourceGrid=widgetSection?.querySelector(".smart-widget-grid");
    if(widgetHeading)contentFor("home").appendChild(widgetHeading);
    const widgetPage={clock:"clock",analogclock:"clock",alarm:"clock",stopwatch:"clock",timer:"clock",tasks:"home",weather:"home",alerts:"home",dockerstacks:"docker",tailscale:"network",homeassistant:"homeassistant"};
    const grids={};
    for(const [id,page] of Object.entries(widgetPage)){
        const widget=sourceGrid?.querySelector(`[data-widget-id="${id}"]`);if(!widget)continue;
        if(!grids[page]){grids[page]=document.createElement("div");grids[page].className="smart-widget-grid page-widget-grid";contentFor(page).appendChild(grids[page]);}
        grids[page].appendChild(widget);
    }
    if(widgetSection)widgetSection.remove();
    move("#docker-page","docker"); move("#homeassistant-page","homeassistant"); move("#network-page","network");
    move(".music-section","media");
    document.querySelector('.smart-widget[data-widget-id="teamspeak"]')?.remove();
    const tsCard=document.querySelector(".teamspeak-card");
    if(tsCard)document.querySelector(".media-status-grid").appendChild(tsCard);
    ["docker-page","homeassistant-page","network-page"].forEach(id=>{const section=document.getElementById(id);if(section){section.hidden=false;section.classList.remove("hidden","content-page");}});
    const metricModal=document.getElementById("metric-detail-modal");if(metricModal)document.querySelector(".dashboard").appendChild(metricModal);
    const picker=document.getElementById("widget-picker-modal");if(picker)document.querySelector(".dashboard").appendChild(picker);
    [".widgets-section",".overview","#widget-modal","#docker-modal"].forEach(selector=>document.querySelector(selector)?.remove());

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
        if (page === "docker") loadStacks();
        if (page === "network") loadTailscale();
        if (page === "homeassistant") loadHomeAssistant();
        if (page === "media") {loadJellyfinNowPlaying();loadNavidromeNowPlaying();loadTeamSpeakStatus();}
    }
    window.setDashboardPage = selectPage;
    pageButtons.forEach(button => button.addEventListener("click", () => selectPage(button.dataset.pageTarget)));
    document.querySelectorAll("[data-open-page]").forEach(button => button.addEventListener("click", () => selectPage(button.dataset.openPage)));
    document.getElementById("page-previous").addEventListener("click",()=>{const i=pages.findIndex(page=>page.dataset.slidePage===document.querySelector(".page-tab.active")?.dataset.pageTarget);selectPage(pageOrder[Math.max(0,i-1)]);});
    document.getElementById("page-next").addEventListener("click",()=>{const i=pages.findIndex(page=>page.dataset.slidePage===document.querySelector(".page-tab.active")?.dataset.pageTarget);selectPage(pageOrder[Math.min(pageOrder.length-1,i+1)]);});
    viewport.addEventListener("scroll",()=>window.requestAnimationFrame(updateCurrentPage),{passive:true});
    window.addEventListener("resize",updateCurrentPage);
    document.addEventListener("keydown",event=>{if(!["ArrowLeft","ArrowRight"].includes(event.key)||event.target.closest("input,textarea,select,button,a,[contenteditable=true]"))return;const i=pageOrder.indexOf(document.querySelector(".page-tab.active")?.dataset.pageTarget);const next=i+(event.key==="ArrowRight"?1:-1);if(pageOrder[next])selectPage(pageOrder[next]);});

    let visibility = {};
    try { visibility = JSON.parse(localStorage.getItem(widgetVisibilityKey) || "{}"); } catch (_) { visibility = {}; }
    function applyVisibility() {
        document.querySelectorAll("[data-widget-id]").forEach(node => {
            const id = node.dataset.widgetId;
            node.classList.toggle("widget-disabled", visibility[id] === false);
        });
    }
    applyVisibility();
    const openButton = document.getElementById("widget-catalog-button");
    openButton.addEventListener("click", () => {
        const modal = document.getElementById("widget-picker-modal");
        const list = document.getElementById("widget-picker-list");
        list.replaceChildren();
        smartWidgets.forEach(([id, title]) => {
            const label = document.createElement("label");
            label.className = "widget-picker-option";
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = visibility[id] !== false;
            checkbox.addEventListener("change", () => {
                visibility[id] = checkbox.checked;
                localStorage.setItem(widgetVisibilityKey, JSON.stringify(visibility));
                applyVisibility();
            });
            const text = document.createElement("span");
            text.textContent = title;
            label.append(checkbox, text);
            list.appendChild(label);
        });
        modal.classList.remove("hidden");
    });
    document.getElementById("close-widget-picker").addEventListener("click", () => {
        document.getElementById("widget-picker-modal").classList.add("hidden");
    });
    const savedPage=localStorage.getItem("masinguilla-active-page");
    if(savedPage&&pageOrder.includes(savedPage))selectPage(savedPage);else updateCurrentPage();
    document.getElementById("jellyfin-refresh").addEventListener("click",loadJellyfinNowPlaying);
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
        const response=await apiFetch("/api/homeassistant"); const data=await response.json();
        const summary=document.getElementById("ha-summary"), status=document.getElementById("ha-page-status"), stats=document.getElementById("ha-stats");
        if (!response.ok || !data.configured || data.available === false) { const message=data.message || data.detail || "Home Assistant no está disponible."; summary.textContent=message; status.textContent=message; stats.replaceChildren(); document.getElementById("ha-entity-list").replaceChildren(); return; }
        summary.textContent=`${data.entities} entidades · ${data.lights.on} luces encendidas`;
        status.textContent="Conectado"; stats.textContent=`${data.entities} entidades · ${data.lights.on}/${data.lights.total} luces encendidas · ${data.switches.on}/${data.switches.total} interruptores activos · ${data.unavailable} no disponibles`;
        ["ha-open-link","ha-page-link"].forEach(id => { const link=document.getElementById(id); link.href=data.url; link.classList.remove("hidden"); });
        await loadHomeAssistantEntities();
    } catch (error) { document.getElementById("ha-summary").textContent=error.message; document.getElementById("ha-page-status").textContent=error.message; }
}

async function loadHomeAssistantEntities() {
    const list=document.getElementById("ha-entity-list");
    try {
        const response=await apiFetch("/api/homeassistant/entities"); const data=await response.json();
        if(!response.ok) throw new Error(data.detail || "No se pudieron consultar las entidades.");
        list.replaceChildren();
        if(!data.entities.length){list.textContent="No hay luces o interruptores disponibles.";return;}
        data.entities.forEach(entity=>{
            const row=document.createElement("div"); row.className="ha-entity-row";
            const name=document.createElement("span"); name.textContent=entity.name;
            const state=document.createElement("span"); state.className="ha-entity-state"; state.textContent=entity.state==="on"?"Encendido":entity.state;
            const toggle=document.createElement("button"); toggle.type="button"; toggle.textContent=entity.state==="on"?"Apagar":"Encender"; toggle.disabled=["unavailable","unknown"].includes(entity.state);
            toggle.addEventListener("click",async()=>{toggle.disabled=true;try{const result=await apiFetch(`/api/homeassistant/entities/${encodeURIComponent(entity.entity_id)}/toggle`,{method:"POST"});const answer=await result.json();if(!result.ok)throw new Error(answer.detail||"No se pudo controlar el dispositivo.");setTimeout(loadHomeAssistant,500);}catch(error){toggle.disabled=false;toggle.title=error.message;}});
            row.append(name,state,toggle);list.appendChild(row);
        });
    } catch(error) { list.textContent=error.message; }
}

async function loadStacks() {
    const grid=document.getElementById("stack-grid");
    try {
        const response=await apiFetch("/api/docker/stacks"); const stacks=await response.json(); if (!response.ok) throw new Error(stacks.detail || "No se pudieron cargar los stacks.");
        const total=stacks.reduce((sum,stack)=>sum+stack.total,0), running=stacks.reduce((sum,stack)=>sum+stack.running,0);
        document.getElementById("stack-widget-summary").textContent=`${stacks.length} stacks · ${running}/${total} contenedores activos`;
        grid.replaceChildren(); if (!stacks.length) { grid.textContent="No hay proyectos Docker detectados."; return; }
        stacks.forEach(stack => {
            const card=document.createElement("article"); card.className="stack-card";
            const heading=document.createElement("div"); heading.className="stack-heading";
            const name=document.createElement("h3"); name.textContent=stack.name;
            const summary=document.createElement("span"); summary.textContent=`${stack.running}/${stack.total} activos`;
            heading.append(name,summary); card.appendChild(heading);
            stack.containers.forEach(item => {
                const service=document.createElement("div"); service.className="stack-container";
                const line=document.createElement("div"); line.className="stack-service";
                const label=document.createElement("span"); label.textContent=item.service || item.name;
                const state=document.createElement("span"); state.className=item.state==="running"?"state-running":"state-stopped"; state.textContent=item.state;
                line.append(label,state); service.appendChild(line);
                const image=document.createElement("p"); image.className="stack-image"; image.textContent=item.image; service.appendChild(image);
                const actions=document.createElement("div"); actions.className="stack-actions";
                const options=item.state==="running"?[["restart","Reiniciar"],["stop","Detener"]]:[["start","Iniciar"]];
                options.forEach(([action,title])=>{const button=document.createElement("button");button.type="button";button.textContent=title;button.addEventListener("click",async()=>{if(action==="stop"&&!confirm(`¿Detener ${item.name}?`))return;actions.querySelectorAll("button").forEach(control=>control.disabled=true);try{const result=await apiFetch(`/api/docker/containers/${encodeURIComponent(item.id)}/${action}`,{method:"POST"});const answer=await result.json().catch(()=>({}));if(!result.ok)throw new Error(answer.detail||"Docker rechazó la acción.");await loadStacks();}catch(error){alert(error.message);actions.querySelectorAll("button").forEach(control=>control.disabled=false);}});actions.appendChild(button);});
                service.appendChild(actions);card.appendChild(service);
            });
            grid.appendChild(card);
        });
    } catch(error) { grid.textContent=error.message; document.getElementById("stack-widget-summary").textContent=error.message; }
}

async function loadTailscale() {
    const list=document.getElementById("tailscale-list"), summary=document.getElementById("tailscale-summary");
    try {
        const response=await apiFetch("/api/tailscale"); const data=await response.json();
        if (!response.ok || !data.available) { const message=data.message||data.detail||"Tailscale no está disponible.";summary.textContent=message;document.getElementById("tailscale-widget-summary").textContent=message;return; }
        summary.textContent=`${data.online} conectados de ${data.total} equipos · servidor ${data.self}`; list.replaceChildren();
        document.getElementById("tailscale-widget-summary").textContent=`${data.online} de ${data.total} equipos conectados`;
        data.devices.forEach(device => { const card=document.createElement("article"); card.className="device-card"; const name=document.createElement("h3"); name.textContent=device.name; const detail=document.createElement("p"); detail.textContent=[device.user,device.os,device.ips.join(" · ")].filter(Boolean).join(" · "); const state=document.createElement("span"); state.className=device.online?"state-running":"state-stopped"; state.textContent=device.online?"En línea":"Desconectado"; card.append(name,detail,state); list.appendChild(card); });
    } catch(error) { summary.textContent=error.message; }
}

let musicQueue=[];
let musicQueueIndex=-1;
let musicCoverObjectUrl="";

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
        musicQueue=data.songs||[]; musicQueueIndex=-1; results.replaceChildren();
        if(!musicQueue.length){results.innerHTML="<p class='muted'>No se encontraron canciones.</p>";return;}
        musicQueue.forEach((song,index)=>{
            const row=document.createElement("button"); row.type="button"; row.className="music-result";
            const art=document.createElement("span"); art.className="music-result-art"; art.textContent="♫";
            const details=document.createElement("span"); details.className="music-result-details";
            const title=document.createElement("strong"); title.textContent=song.title||"Sin título";
            const subtitle=document.createElement("span"); subtitle.textContent=[song.artist,song.album].filter(Boolean).join(" · ");
            const duration=document.createElement("span"); duration.className="music-result-duration"; duration.textContent=musicTime(song.duration);
            details.append(title,subtitle);row.append(art,details,duration);row.addEventListener("click",()=>playMusicSong(index));results.appendChild(row);
            if(song.coverArt) loadMusicCover(song.coverArt,art);
        });
    } catch(error) { results.replaceChildren(); errorNode.textContent=error.message; }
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
    musicQueueIndex=index;errorNode.textContent="";
    document.getElementById("music-title").textContent=song.title||"Sin título";
    document.getElementById("music-artist").textContent=[song.artist,song.album].filter(Boolean).join(" · ");
    const cover=document.getElementById("music-cover");
    if(musicCoverObjectUrl)URL.revokeObjectURL(musicCoverObjectUrl);
    cover.hidden=true;musicCoverObjectUrl="";
    if(song.coverArt){try{const response=await apiFetch(`/api/navidrome/cover/${encodeURIComponent(song.coverArt)}?size=512`);if(response.ok){musicCoverObjectUrl=URL.createObjectURL(await response.blob());cover.src=musicCoverObjectUrl;cover.hidden=false;}}catch(_) {}}
    try {
        const response=await apiFetch(`/api/navidrome/stream-ticket?song_id=${encodeURIComponent(song.id)}`,{method:"POST"});
        const data=await response.json();if(!response.ok)throw new Error(data.detail||"Navidrome no pudo preparar la reproducción.");
        audio.src=data.url;await audio.play();document.getElementById("music-play").textContent="Ⅱ";
        document.getElementById("music-duration").textContent=musicTime(song.duration);
        document.querySelectorAll(".music-result").forEach((row,rowIndex)=>row.classList.toggle("is-playing",rowIndex===index));
    } catch(error){errorNode.textContent=error.message;document.getElementById("music-play").textContent="▶";}
}

function setupMusicPlayer() {
    const audio=document.getElementById("music-audio");
    document.getElementById("music-search-form").addEventListener("submit",event=>{event.preventDefault();const query=document.getElementById("music-search-input").value.trim();if(query.length>=2)loadMusicSongs("/api/navidrome/search?q="+encodeURIComponent(query));});
    document.getElementById("music-random").addEventListener("click",()=>loadMusicSongs("/api/navidrome/random"));
    document.getElementById("music-play").addEventListener("click",async()=>{if(!audio.src){if(musicQueue.length)await playMusicSong(Math.max(0,musicQueueIndex));return;}if(audio.paused){try{await audio.play();}catch(error){document.getElementById("music-error").textContent=error.message;}}else audio.pause();});
    document.getElementById("music-previous").addEventListener("click",()=>playMusicSong(Math.max(0,musicQueueIndex-1)));
    document.getElementById("music-next").addEventListener("click",()=>playMusicSong((musicQueueIndex+1)%Math.max(musicQueue.length,1)));
    document.getElementById("music-volume").addEventListener("input",event=>{audio.volume=Number(event.target.value);localStorage.setItem("masinguilla-music-volume",event.target.value);});
    audio.volume=Number(localStorage.getItem("masinguilla-music-volume")||0.8);
    document.getElementById("music-volume").value=audio.volume;
    document.getElementById("music-seek").addEventListener("input",event=>{if(audio.duration)audio.currentTime=(Number(event.target.value)/1000)*audio.duration;});
    audio.addEventListener("timeupdate",()=>{if(audio.duration){document.getElementById("music-seek").value=Math.round(audio.currentTime/audio.duration*1000);document.getElementById("music-current-time").textContent=musicTime(audio.currentTime);document.getElementById("music-duration").textContent=musicTime(audio.duration);}});
    audio.addEventListener("play",()=>document.getElementById("music-play").textContent="Ⅱ");
    audio.addEventListener("pause",()=>document.getElementById("music-play").textContent="▶");
    audio.addEventListener("ended",()=>{if(musicQueueIndex+1<musicQueue.length)playMusicSong(musicQueueIndex+1);});
    audio.addEventListener("error",()=>{if(audio.currentSrc)document.getElementById("music-error").textContent="No se pudo reproducir el audio. Revisa la conexión de Navidrome.";});
    loadMusicStatus();
}

function setupTimers() {
    let watchStart=Number(localStorage.getItem("masinguilla-watch-start")||0), watchElapsed=Number(localStorage.getItem("masinguilla-watch-elapsed")||0);
    let watchRunning=!!watchStart;
    document.getElementById("stopwatch-toggle").textContent=watchRunning?"Pausar":"Iniciar";
    const formatWatch=ms=>{const tenths=Math.floor(ms/100);return `${String(Math.floor(tenths/600)).padStart(2,"0")}:${String(Math.floor(tenths/10)%60).padStart(2,"0")}.${tenths%10}`;};
    const renderWatch=()=>document.getElementById("stopwatch-display").textContent=formatWatch(watchElapsed+(watchRunning?Date.now()-watchStart:0));
    document.getElementById("stopwatch-toggle").addEventListener("click", event=>{ if(watchRunning){watchElapsed+=Date.now()-watchStart;watchStart=0;watchRunning=false;}else{watchStart=Date.now();watchRunning=true;} localStorage.setItem("masinguilla-watch-start",String(watchStart));localStorage.setItem("masinguilla-watch-elapsed",String(watchElapsed));event.currentTarget.textContent=watchRunning?"Pausar":"Continuar";renderWatch(); });
    document.getElementById("stopwatch-reset").addEventListener("click",()=>{watchStart=0;watchElapsed=0;watchRunning=false;localStorage.removeItem("masinguilla-watch-start");localStorage.setItem("masinguilla-watch-elapsed","0");document.getElementById("stopwatch-toggle").textContent="Iniciar";renderWatch();});
    const minutesInput=document.getElementById("timer-minutes"), secondsInput=document.getElementById("timer-seconds"), timerDisplay=document.getElementById("timer-display"), timerToggle=document.getElementById("timer-toggle");
    let endAt=Number(localStorage.getItem("masinguilla-timer-end")||0);
    let savedRemaining=localStorage.getItem("masinguilla-timer-remaining");
    if(savedRemaining==="0"){localStorage.removeItem("masinguilla-timer-remaining");savedRemaining=null;}
    let remaining=savedRemaining===null?0:Number(savedRemaining);
    let finished=false;
    let alarmContext=null;
    const configuredSeconds=()=>Math.max(0,Math.min(999,Number(minutesInput.value)||0))*60+Math.max(0,Math.min(59,Number(secondsInput.value)||0));
    const formatTimer=total=>`${String(Math.floor(total/60)).padStart(2,"0")}:${String(total%60).padStart(2,"0")}`;
    const playTimerAlarm=()=>{
        if(navigator.vibrate) navigator.vibrate([250,120,250,120,500]);
        if(!alarmContext) return;
        [0,0.35,0.7].forEach(delay=>{const oscillator=alarmContext.createOscillator(),gain=alarmContext.createGain();oscillator.frequency.value=880;gain.gain.setValueAtTime(0.0001,alarmContext.currentTime+delay);gain.gain.exponentialRampToValueAtTime(0.16,alarmContext.currentTime+delay+0.02);gain.gain.exponentialRampToValueAtTime(0.0001,alarmContext.currentTime+delay+0.2);oscillator.connect(gain);gain.connect(alarmContext.destination);oscillator.start(alarmContext.currentTime+delay);oscillator.stop(alarmContext.currentTime+delay+0.22);});
    };
    const alarmTime=document.getElementById("alarm-time"), alarmToggle=document.getElementById("alarm-toggle"), alarmStatus=document.getElementById("alarm-status");
    let dailyAlarmTime=localStorage.getItem("masinguilla-daily-alarm-time")||"07:00";
    let dailyAlarmEnabled=localStorage.getItem("masinguilla-daily-alarm-enabled")==="true";
    let lastAlarmDate=localStorage.getItem("masinguilla-daily-alarm-last")||"";
    alarmTime.value=dailyAlarmTime;
    const renderAlarm=()=>{alarmToggle.textContent=dailyAlarmEnabled?"Desactivar alarma":"Activar alarma";alarmStatus.textContent=dailyAlarmEnabled?`Alarma diaria activa a las ${dailyAlarmTime}. Deja esta página abierta para que suene.`:"Alarma desactivada.";};
    alarmTime.addEventListener("change",()=>{dailyAlarmTime=alarmTime.value;localStorage.setItem("masinguilla-daily-alarm-time",dailyAlarmTime);renderAlarm();});
    alarmToggle.addEventListener("click",async()=>{dailyAlarmEnabled=!dailyAlarmEnabled;if(dailyAlarmEnabled){dailyAlarmTime=alarmTime.value||"07:00";localStorage.setItem("masinguilla-daily-alarm-time",dailyAlarmTime);if(!alarmContext&&window.AudioContext)alarmContext=new AudioContext();if(alarmContext?.state==="suspended")await alarmContext.resume();}localStorage.setItem("masinguilla-daily-alarm-enabled",String(dailyAlarmEnabled));renderAlarm();});
    renderAlarm();
    const renderTimer=()=>{
        const total=endAt?Math.max(0,Math.ceil((endAt-Date.now())/1000)):(finished?0:(savedRemaining!==null?remaining:configuredSeconds()));
        timerDisplay.textContent=formatTimer(total);
        if(endAt&&total===0){endAt=0;remaining=0;finished=true;localStorage.removeItem("masinguilla-timer-end");localStorage.removeItem("masinguilla-timer-remaining");timerToggle.textContent="Terminado";timerToggle.disabled=true;timerDisplay.classList.add("timer-finished");playTimerAlarm();}
    };
    minutesInput.addEventListener("input",()=>{if(!endAt&&savedRemaining===null) renderTimer();});
    secondsInput.addEventListener("input",()=>{if(!endAt&&savedRemaining===null) renderTimer();});
    timerToggle.addEventListener("click",async()=>{
        if(endAt){remaining=Math.max(0,Math.ceil((endAt-Date.now())/1000));endAt=0;localStorage.removeItem("masinguilla-timer-end");localStorage.setItem("masinguilla-timer-remaining",String(remaining));savedRemaining=String(remaining);timerToggle.textContent="Continuar";}
        else {const duration=savedRemaining===null?configuredSeconds():remaining;if(duration<1){timerDisplay.textContent="Indica un tiempo";return;}if(!alarmContext&&window.AudioContext){alarmContext=new AudioContext();}if(alarmContext?.state==="suspended") await alarmContext.resume();endAt=Date.now()+duration*1000;remaining=0;finished=false;localStorage.setItem("masinguilla-timer-end",String(endAt));localStorage.removeItem("masinguilla-timer-remaining");savedRemaining=null;timerToggle.disabled=false;timerToggle.textContent="Pausar";timerDisplay.classList.remove("timer-finished");}
        renderTimer();
    });
    document.getElementById("timer-reset").addEventListener("click",()=>{endAt=0;remaining=0;savedRemaining=null;finished=false;localStorage.removeItem("masinguilla-timer-end");localStorage.removeItem("masinguilla-timer-remaining");timerToggle.disabled=false;timerToggle.textContent="Iniciar";timerDisplay.classList.remove("timer-finished");renderTimer();});
    if(endAt) timerToggle.textContent="Pausar"; else if(savedRemaining!==null) timerToggle.textContent="Continuar";
    const checkDailyAlarm=()=>{if(!dailyAlarmEnabled)return;const now=new Date(),today=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;if(`${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`===dailyAlarmTime&&lastAlarmDate!==today){lastAlarmDate=today;localStorage.setItem("masinguilla-daily-alarm-last",today);alarmStatus.textContent=`Alarma sonando · ${dailyAlarmTime}`;playTimerAlarm();}};
    renderWatch();renderTimer();window.setInterval(()=>{if(watchRunning)renderWatch();renderTimer();checkDailyAlarm();},250);
}

function localDateKey(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;}

function setupCalendar(){
    const grid=document.getElementById("calendar-grid"), monthLabel=document.getElementById("calendar-month"), note=document.getElementById("calendar-note"), selectedLabel=document.getElementById("selected-date-label"), status=document.getElementById("calendar-note-status");
    if(!grid)return;
    let shown=new Date();shown.setDate(1);let selected=localDateKey(new Date());
    let notes={};try{notes=JSON.parse(localStorage.getItem("masinguilla-calendar-notes")||"{}");}catch(_){notes={};}
    const render=()=>{grid.replaceChildren();monthLabel.textContent=shown.toLocaleDateString("es-ES",{month:"long",year:"numeric"});["L","M","X","J","V","S","D"].forEach(day=>{const cell=document.createElement("span");cell.className="calendar-weekday";cell.textContent=day;grid.appendChild(cell);});const offset=(shown.getDay()+6)%7;const count=new Date(shown.getFullYear(),shown.getMonth()+1,0).getDate();for(let i=0;i<offset;i++){const blank=document.createElement("span");blank.className="calendar-day empty";grid.appendChild(blank);}for(let day=1;day<=count;day++){const date=new Date(shown.getFullYear(),shown.getMonth(),day),key=localDateKey(date),button=document.createElement("button");button.type="button";button.className="calendar-day";button.textContent=String(day);button.classList.toggle("selected",key===selected);button.classList.toggle("today",key===localDateKey(new Date()));button.classList.toggle("has-note",Boolean(notes[key]));button.setAttribute("aria-label",date.toLocaleDateString("es-ES",{dateStyle:"full"}));button.addEventListener("click",()=>{selected=key;note.value=notes[key]||"";selectedLabel.textContent=date.toLocaleDateString("es-ES",{dateStyle:"full"});status.textContent=notes[key]?"Hay una nota guardada para este día.":"";render();});grid.appendChild(button);}const date=new Date(`${selected}T12:00:00`);selectedLabel.textContent=date.toLocaleDateString("es-ES",{dateStyle:"full"});note.value=notes[selected]||"";};
    document.getElementById("calendar-prev").addEventListener("click",()=>{shown.setMonth(shown.getMonth()-1);selected=localDateKey(shown);render();});document.getElementById("calendar-next").addEventListener("click",()=>{shown.setMonth(shown.getMonth()+1);selected=localDateKey(shown);render();});
    document.getElementById("save-calendar-note").addEventListener("click",()=>{const value=note.value.trim();if(value)notes[selected]=value;else delete notes[selected];localStorage.setItem("masinguilla-calendar-notes",JSON.stringify(notes));status.textContent=value?"Nota guardada en este navegador.":"Nota eliminada.";render();});render();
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
            const availableActions = item.state === "running"
                ? [["stop", "DETENER"], ["restart", "REINICIAR"]]
                : [["start", "INICIAR"]];

            availableActions.forEach(([action, label]) => {
                const button = document.createElement("button");
                button.textContent = label;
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
                        await loadDockerContainers();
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
    console.log("Masinguilla Control Deck iniciado.");

    setupLogin();
    setupPagesAndWidgetCatalog();
    loadShortcuts();

    setupEditMode();
    setupMetricDetails();
    setupTasks();
    setupWeather();
    setupTimers();
    setupCalendar();
    setupServiceLinks();
    setupMusicPlayer();
    document.getElementById("refresh-stacks").addEventListener("click",loadStacks);
    loadAlerts();
    loadHomeAssistant();
    window.setInterval(loadAlerts, 10000);
    window.setInterval(loadHomeAssistant, 30000);
    loadStacks();
    loadTailscale();
    updateClock();
    window.setInterval(updateClock, 1000);
    loadSystemMetrics();
    window.setInterval(loadSystemMetrics, 2000);
    loadTeamSpeakStatus();
    window.setInterval(loadTeamSpeakStatus, 15000);
    window.setInterval(()=>{if(document.querySelector('.page-tab.active')?.dataset.pageTarget==="media"){loadJellyfinNowPlaying();loadNavidromeNowPlaying();loadTeamSpeakStatus();}},20000);
});
