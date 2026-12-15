
/* ==========================================
   MASINGUILLA CONTROL DECK
   JAVASCRIPT PRINCIPAL
========================================== */
console.log("PRUEBA: app.js se está ejecutando");

console.log("ANTES DE LAS FUNCIONES:", {
    loadWidgets: typeof loadWidgets,
    loadShortcuts: typeof loadShortcuts
});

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
        const response = await fetch("/api/widgets");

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
                    const response = await fetch(`/api/widgets/${widget.id}`, {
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
                    const response = await fetch(`/api/widgets/${widget.id}`, {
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
            const response = await fetch("/api/widgets", {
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
            description: "Iniciar, detener y reiniciar contenedores."
        },
        {
            name: "Servicios del servidor",
            description: "Administrar los servicios de Ubuntu."
        },
        {
            name: "Registros del sistema",
            description: "Consultar los registros y errores."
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

        if (shortcut.name === "Contenedores Docker") {
            button.textContent = "ADMINISTRAR CONTENEDORES";
            button.disabled = false;
            button.style.cursor = "pointer";
            button.style.opacity = "1";

            button.addEventListener("click", () => {
                const dockerModal = document.getElementById("docker-modal");

                if (dockerModal) {
                    dockerModal.classList.remove("hidden");
                } else {
                    console.error("No se encontró docker-modal");
                }
            });

        } else {
            button.textContent = "PRÓXIMAMENTE";
            button.disabled = true;
        }

        card.appendChild(title);
        card.appendChild(description);
        card.appendChild(button);

        container.appendChild(card);
    });

    console.log("Accesos directos cargados correctamente.");
}


/* ==========================================
   5. CERRAR VENTANA DOCKER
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

    loadWidgets();
    loadShortcuts();

    setupEditMode();
    setupWidgetModal();
    setupDockerModal();
});
console.log("DESPUÉS DE LAS FUNCIONES:", {
    loadWidgets: typeof loadWidgets,
    loadShortcuts: typeof loadShortcuts,
    setupEditMode: typeof setupEditMode,
    setupWidgetModal: typeof setupWidgetModal,
    setupDockerModal: typeof setupDockerModal
});