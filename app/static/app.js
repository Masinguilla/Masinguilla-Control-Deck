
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
        {
            name: "Contenedores Docker",
            description: "Ver el estado y controlar los contenedores del servidor.",
            action: "docker"
        },
        {
            name: "Actualizar estado",
            description: "Consultar de nuevo los recursos del servidor.",
            action: "refresh"
        },
        {
            name: "TeamSpeak",
            description: "Ver cuántas personas están conectadas.",
            action: "teamspeak"
        }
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
        if (shortcut.action === "docker") {
            button.textContent = "ADMINISTRAR CONTENEDORES";
            button.addEventListener("click", () => {
                const dockerModal = document.getElementById("docker-modal");

                if (dockerModal) {
                    dockerModal.classList.remove("hidden");
                    loadDockerContainers();
                } else {
                    console.error("No se encontró docker-modal");
                }
            });
        } else if (shortcut.action === "refresh") {
            button.textContent = "ACTUALIZAR";
            button.addEventListener("click", () => {
                loadSystemMetrics();
                loadWidgets();
            });
        } else if (shortcut.action === "teamspeak") {
            button.textContent = "VER CONECTADOS";
            button.addEventListener("click", () => {
                document.querySelector(".teamspeak-card").scrollIntoView({ behavior: "smooth", block: "center" });
            });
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
            document.getElementById("smart-teamspeak-count").textContent = "—";
            document.getElementById("smart-teamspeak-detail").textContent = status.message;
            card.classList.add("is-offline");
            return;
        }

        document.getElementById("teamspeak-count").textContent =
            status.clients + (status.clients === 1 ? " conectado" : " conectados");
        document.getElementById("teamspeak-detail").textContent =
            status.server_name + (status.max_clients ? " · " + status.max_clients + " plazas" : "");
        document.getElementById("teamspeak-updated").textContent =
            "Actualizado " + new Date().toLocaleTimeString();
        document.getElementById("smart-teamspeak-count").textContent = status.clients;
        document.getElementById("smart-teamspeak-detail").textContent = status.server_name;
        card.classList.remove("is-offline");
    } catch (error) {
        document.getElementById("teamspeak-count").textContent = "—";
        document.getElementById("teamspeak-detail").textContent = error.message;
        document.getElementById("smart-teamspeak-count").textContent = "—";
        document.getElementById("smart-teamspeak-detail").textContent = error.message;
        card.classList.add("is-offline");
    }
}

const smartWidgets = [
    ["clock", "Hora"], ["tasks", "Tareas"], ["weather", "Clima"],
    ["alerts", "Alertas"], ["stopwatch", "Cronómetro"], ["timer", "Temporizador"],
    ["homeassistant", "Home Assistant"], ["teamspeak", "TeamSpeak"],
    ["dockerstacks", "Stacks Docker"], ["tailscale", "Dispositivos Tailscale"]
];
const widgetVisibilityKey = "masinguilla-widget-visibility";

function setupPagesAndWidgetCatalog() {
    const pageButtons = [...document.querySelectorAll("[data-page-target]")];
    function selectPage(page) {
        document.querySelectorAll("[data-view]").forEach(view => {
            const isHidden = view.dataset.view !== page;
            view.hidden = isHidden;
            view.classList.toggle("hidden", isHidden);
        });
        pageButtons.forEach(button => button.classList.toggle("active", button.dataset.pageTarget === page));
        if (page === "docker") loadStacks();
        if (page === "network") loadTailscale();
        if (page === "homeassistant") loadHomeAssistant();
    }
    pageButtons.forEach(button => button.addEventListener("click", () => selectPage(button.dataset.pageTarget)));
    document.querySelectorAll("[data-open-page]").forEach(button => button.addEventListener("click", () => selectPage(button.dataset.openPage)));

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
}

async function loadTasks() {
    const list = document.getElementById("task-list");
    try {
        const response = await apiFetch("/api/tasks");
        if (!response.ok) throw new Error("No se pudieron cargar las tareas.");
        const tasks = await response.json();
        list.replaceChildren();
        if (!tasks.length) { list.innerHTML = '<li class="muted">No tienes tareas pendientes.</li>'; return; }
        tasks.forEach(task => {
            const row = document.createElement("li");
            row.className = task.completed ? "task-completed" : "";
            const check = document.createElement("input");
            check.type = "checkbox"; check.checked = task.completed; check.setAttribute("aria-label", "Marcar tarea");
            check.addEventListener("change", async () => {
                await apiFetch(`/api/tasks/${task.id}`, { method: "PATCH", headers: {"Content-Type":"application/json"}, body: JSON.stringify({completed: check.checked}) });
                loadTasks();
            });
            const title = document.createElement("span"); title.textContent = task.title;
            const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "×"; remove.setAttribute("aria-label", "Eliminar tarea");
            remove.addEventListener("click", async () => { await apiFetch(`/api/tasks/${task.id}`, {method:"DELETE"}); loadTasks(); });
            row.append(check, title, remove); list.appendChild(row);
        });
    } catch (error) { list.innerHTML = ""; const li = document.createElement("li"); li.className="muted"; li.textContent=error.message; list.appendChild(li); }
}

function setupTasks() {
    document.getElementById("task-form").addEventListener("submit", async event => {
        event.preventDefault();
        const input = document.getElementById("task-input");
        const title = input.value.trim(); if (!title) return;
        const response = await apiFetch("/api/tasks", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({title})});
        if (!response.ok) { alert("No se pudo guardar la tarea."); return; }
        input.value = ""; loadTasks();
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
        const response = await apiFetch("/api/weather?city=" + encodeURIComponent(city));
        const data = await response.json(); if (!response.ok) throw new Error(data.detail || "No se pudo consultar el clima.");
        const current = data.current;
        content.replaceChildren();
        const temp = document.createElement("strong"); temp.textContent = Math.round(current.temperature_2m) + "°";
        const desc = document.createElement("span"); desc.textContent = `${data.city}, ${data.country} · ${weatherDescriptions[current.weather_code] || "Condición actual"}`;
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
        if (!data.configured || data.available === false) { summary.textContent=data.message; status.textContent=data.message; stats.replaceChildren(); return; }
        summary.textContent=`${data.entities} entidades · ${data.lights.on} luces encendidas`;
        status.textContent="Conectado"; stats.textContent=`${data.entities} entidades · ${data.lights.on}/${data.lights.total} luces encendidas · ${data.switches.on}/${data.switches.total} interruptores activos · ${data.unavailable} no disponibles`;
        ["ha-open-link","ha-page-link"].forEach(id => { const link=document.getElementById(id); link.href=data.url; link.classList.remove("hidden"); });
    } catch (error) { document.getElementById("ha-summary").textContent=error.message; document.getElementById("ha-page-status").textContent=error.message; }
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
            stack.containers.forEach(item => { const line=document.createElement("div"); line.className="stack-service"; const label=document.createElement("span"); label.textContent=item.service || item.name; const state=document.createElement("span"); state.className=item.state==="running"?"state-running":"state-stopped"; state.textContent=item.state; line.append(label,state); card.appendChild(line); });
            grid.appendChild(card);
        });
    } catch(error) { grid.textContent=error.message; document.getElementById("stack-widget-summary").textContent=error.message; }
}

async function loadTailscale() {
    const list=document.getElementById("tailscale-list"), summary=document.getElementById("tailscale-summary");
    try {
        const response=await apiFetch("/api/tailscale"); const data=await response.json();
        if (!data.available) { summary.textContent=data.message; document.getElementById("tailscale-widget-summary").textContent=data.message; return; }
        summary.textContent=`${data.online} conectados de ${data.total} equipos · servidor ${data.self}`; list.replaceChildren();
        document.getElementById("tailscale-widget-summary").textContent=`${data.online} de ${data.total} equipos conectados`;
        data.devices.forEach(device => { const card=document.createElement("article"); card.className="device-card"; const name=document.createElement("h3"); name.textContent=device.name; const detail=document.createElement("p"); detail.textContent=[device.user,device.os,device.ips.join(" · ")].filter(Boolean).join(" · "); const state=document.createElement("span"); state.className=device.online?"state-running":"state-stopped"; state.textContent=device.online?"En línea":"Desconectado"; card.append(name,detail,state); list.appendChild(card); });
    } catch(error) { summary.textContent=error.message; }
}

function setupTimers() {
    let watchStart=Number(localStorage.getItem("masinguilla-watch-start")||0), watchElapsed=Number(localStorage.getItem("masinguilla-watch-elapsed")||0);
    let watchRunning=!!watchStart;
    document.getElementById("stopwatch-toggle").textContent=watchRunning?"Pausar":"Iniciar";
    const formatWatch=ms=>{const tenths=Math.floor(ms/100);return `${String(Math.floor(tenths/600)).padStart(2,"0")}:${String(Math.floor(tenths/10)%60).padStart(2,"0")}.${tenths%10}`;};
    const renderWatch=()=>document.getElementById("stopwatch-display").textContent=formatWatch(watchElapsed+(watchRunning?Date.now()-watchStart:0));
    document.getElementById("stopwatch-toggle").addEventListener("click", event=>{ if(watchRunning){watchElapsed+=Date.now()-watchStart;watchStart=0;watchRunning=false;}else{watchStart=Date.now();watchRunning=true;} localStorage.setItem("masinguilla-watch-start",String(watchStart));localStorage.setItem("masinguilla-watch-elapsed",String(watchElapsed));event.currentTarget.textContent=watchRunning?"Pausar":"Continuar";renderWatch(); });
    document.getElementById("stopwatch-reset").addEventListener("click",()=>{watchStart=0;watchElapsed=0;watchRunning=false;localStorage.removeItem("masinguilla-watch-start");localStorage.setItem("masinguilla-watch-elapsed","0");document.getElementById("stopwatch-toggle").textContent="Iniciar";renderWatch();});
    const timerInput=document.getElementById("timer-minutes"), timerDisplay=document.getElementById("timer-display");
    let endAt=Number(localStorage.getItem("masinguilla-timer-end")||0), remaining=Number(localStorage.getItem("masinguilla-timer-remaining")||0);
    document.getElementById("timer-toggle").textContent=endAt?"Pausar":(remaining?"Continuar":"Iniciar");
    const renderTimer=()=>{let seconds=endAt?Math.max(0,Math.ceil((endAt-Date.now())/1000)):remaining||Number(timerInput.value||5)*60;timerDisplay.textContent=`${String(Math.floor(seconds/60)).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;if(endAt&&seconds===0){endAt=0;remaining=0;localStorage.removeItem("masinguilla-timer-end");localStorage.setItem("masinguilla-timer-remaining","0");document.getElementById("timer-toggle").textContent="Iniciar";timerDisplay.classList.add("timer-finished");}}
    document.getElementById("timer-toggle").addEventListener("click",event=>{if(endAt){remaining=Math.max(0,Math.ceil((endAt-Date.now())/1000));endAt=0;localStorage.removeItem("masinguilla-timer-end");localStorage.setItem("masinguilla-timer-remaining",String(remaining));event.currentTarget.textContent="Continuar";}else{if(!remaining)remaining=Math.max(1,Number(timerInput.value)||1)*60;endAt=Date.now()+remaining*1000;remaining=0;localStorage.setItem("masinguilla-timer-end",String(endAt));localStorage.removeItem("masinguilla-timer-remaining");event.currentTarget.textContent="Pausar";timerDisplay.classList.remove("timer-finished");}renderTimer();});
    document.getElementById("timer-reset").addEventListener("click",()=>{endAt=0;remaining=0;localStorage.removeItem("masinguilla-timer-end");localStorage.removeItem("masinguilla-timer-remaining");document.getElementById("timer-toggle").textContent="Iniciar";timerDisplay.classList.remove("timer-finished");renderTimer();});
    renderWatch();renderTimer();window.setInterval(()=>{if(watchRunning)renderWatch();renderTimer();},100);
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
    loadWidgets();
    loadShortcuts();

    setupEditMode();
    setupWidgetModal();
    setupDockerModal();
    setupMetricDetails();
    setupPagesAndWidgetCatalog();
    setupTasks();
    setupWeather();
    setupTimers();
    loadAlerts();
    loadHomeAssistant();
    window.setInterval(loadAlerts, 10000);
    window.setInterval(loadHomeAssistant, 30000);
    loadStacks();
    loadTailscale();
    const welcome = document.querySelector(".welcome");
    const shortcuts = document.querySelector(".shortcuts-section");
    welcome.insertAdjacentElement("afterend", shortcuts);

    updateClock();
    window.setInterval(updateClock, 1000);
    loadSystemMetrics();
    window.setInterval(loadSystemMetrics, 2000);
    loadTeamSpeakStatus();
    window.setInterval(loadTeamSpeakStatus, 15000);
    window.setInterval(() => {
        const dockerModal = document.getElementById("docker-modal");
        if (dockerModal && !dockerModal.classList.contains("hidden")) {
            loadDockerContainers();
        }
    }, 5000);
});
console.log("DESPUÉS DE LAS FUNCIONES:", {
    loadWidgets: typeof loadWidgets,
    loadShortcuts: typeof loadShortcuts,
    setupEditMode: typeof setupEditMode,
    setupWidgetModal: typeof setupWidgetModal,
    setupDockerModal: typeof setupDockerModal
});
