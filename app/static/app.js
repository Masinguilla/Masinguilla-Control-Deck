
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
            name: "Documentación de la API",
            description: "Abrir la documentación técnica del panel.",
            action: "docs"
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
        } else {
            button.textContent = "ABRIR DOCUMENTACIÓN";
            button.addEventListener("click", () => window.open("/docs", "_blank", "noopener"));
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

function updateMetric(prefix, percent, detail) {
    const value = document.getElementById(prefix + "-value");
    const bar = document.getElementById(prefix + "-bar");
    const description = document.getElementById(prefix + "-detail");
    if (value) value.textContent = percent.toFixed(1) + "%";
    if (bar) bar.style.width = Math.max(0, Math.min(percent, 100)) + "%";
    if (description) description.textContent = detail;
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
        document.getElementById("hostname-value").textContent = metrics.hostname;
        document.getElementById("uptime-value").textContent = "Tiempo activo: " + formatUptime(metrics.uptime_seconds);
        document.getElementById("load-value").textContent =
            "Carga (1/5/15 min): " + metrics.load_average.map(value => value.toFixed(2)).join(" / ");
        document.getElementById("metrics-updated").textContent =
            "Actualizado " + new Date(metrics.updated_at * 1000).toLocaleTimeString();
        if (connection) document.getElementById("connection-label").textContent = "SISTEMA EN LÍNEA";
        document.body.classList.remove("server-offline");
    } catch (error) {
        if (connection) document.getElementById("connection-label").textContent = "SIN CONEXIÓN";
        document.getElementById("metrics-updated").textContent = error.message;
        document.body.classList.add("server-offline");
    }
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
    loadSystemMetrics();
    window.setInterval(loadSystemMetrics, 2000);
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
