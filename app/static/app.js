async function loadWidgets() {
    const container = document.getElementById("widgets-container");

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
        // Botón para editar el widget
const editWidgetButton = document.createElement("button");
editWidgetButton.className = "edit-widget-button";
editWidgetButton.textContent = "EDITAR";

editWidgetButton.addEventListener("click", async () => {
    const newName = prompt("Nuevo nombre del widget:", widget.name);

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

// Botón para eliminar widget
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
        console.error("Error:", error);
        container.innerHTML = "<p>No se pudieron cargar los widgets.</p>";
    }
}

document.addEventListener("DOMContentLoaded", loadWidgets);
// Control del modo edición
const editButton = document.getElementById("edit-mode-toggle");

editButton.addEventListener("click", () => {
    document.body.classList.toggle("edit-mode");

    const editing = document.body.classList.contains("edit-mode");

    editButton.textContent = editing
        ? "✓ SALIR DE EDICIÓN"
        : "✎ MODO EDICIÓN";
});
// Ventana para añadir widgets

const addWidgetButton = document.getElementById("add-widget-button");
const widgetModal = document.getElementById("widget-modal");
const cancelWidgetButton = document.getElementById("cancel-widget");

addWidgetButton.addEventListener("click", () => {
    widgetModal.classList.remove("hidden");
});

cancelWidgetButton.addEventListener("click", () => {
    widgetModal.classList.add("hidden");
});
// Guardar un nuevo widget en SQLite

const saveWidgetButton = document.getElementById("save-widget");
const widgetNameInput = document.getElementById("widget-name");
const widgetTypeSelect = document.getElementById("widget-type");
const widgetColorInput = document.getElementById("widget-color");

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

        await loadWidgets();

    } catch (error) {
        alert(error.message);
        console.error(error);
    }
});
// CENTRO DE OPERACIONES

function loadShortcuts() {
    const container = document.getElementById("shortcuts-container");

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
                document.getElementById("docker-modal")
                    .classList.remove("hidden");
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
}
document.addEventListener("DOMContentLoaded", loadShortcuts);
// ADMINISTRACIÓN DOCKER

const dockerModal = document.getElementById("docker-modal");
const closeDockerModal = document.getElementById("close-docker-modal");

closeDockerModal.addEventListener("click", () => {
    dockerModal.classList.add("hidden");
});

