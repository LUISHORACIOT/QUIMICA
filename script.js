(() => {
  "use strict";

  const fileInput = document.getElementById("fileInput");
  const dropZone = document.getElementById("dropZone");
  const fileInfo = document.getElementById("fileInfo");
  const fileName = document.getElementById("fileName");
  const fileSize = document.getElementById("fileSize");
  const fileIcon = document.getElementById("fileIcon");
  const removeFile = document.getElementById("removeFile");
  const analyzeButton = document.getElementById("analyzeButton");
  const status = document.getElementById("status");
  const result = document.getElementById("result");
  let selectedFile = null;
  const apiBase = window.DOCUMENT_ANALYZER_API_URL ||
    (window.location.hostname.endsWith(".github.io")
      ? "https://proyectomruv-api.onrender.com"
      : window.location.origin);

  const formats = new Set([
    ".pdf", ".docx", ".xls", ".xlsx", ".xlsm", ".xlsb", ".csv"
  ]);

  function formatSize(bytes) {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function setFile(file) {
    status.textContent = "";
    status.className = "status";
    result.hidden = true;

    if (!file) {
      selectedFile = null;
      fileInfo.hidden = true;
      analyzeButton.disabled = true;
      return;
    }

    const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!formats.has(extension)) {
      selectedFile = null;
      fileInfo.hidden = true;
      analyzeButton.disabled = true;
      status.textContent = "Selecciona un archivo PDF, Word o Excel.";
      status.className = "status is-error";
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      selectedFile = null;
      fileInfo.hidden = true;
      analyzeButton.disabled = true;
      status.textContent = "El archivo supera el límite de 10 MB.";
      status.className = "status is-error";
      return;
    }

    selectedFile = file;
    fileName.textContent = file.name;
    fileSize.textContent = formatSize(file.size);
    fileIcon.textContent = extension === ".pdf" ? "PDF" : [".doc", ".docx"].includes(extension) ? "WORD" : "EXCEL";
    fileInfo.hidden = false;
    analyzeButton.disabled = false;
  }

  function chips(container, values) {
    container.replaceChildren();
    values.forEach(value => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = value;
      container.append(chip);
    });
  }

  fileInput.addEventListener("change", () => setFile(fileInput.files[0]));
  removeFile.addEventListener("click", () => {
    fileInput.value = "";
    setFile(null);
  });

  ["dragenter", "dragover"].forEach(type => {
    dropZone.addEventListener(type, event => {
      event.preventDefault();
      dropZone.classList.add("is-dragging");
    });
  });
  ["dragleave", "drop"].forEach(type => {
    dropZone.addEventListener(type, event => {
      event.preventDefault();
      dropZone.classList.remove("is-dragging");
    });
  });
  dropZone.addEventListener("drop", event => setFile(event.dataTransfer.files[0]));

  analyzeButton.addEventListener("click", async () => {
    if (!selectedFile) return;
    analyzeButton.disabled = true;
    fileInput.disabled = true;
    status.className = "status";
    status.textContent = "Leyendo el archivo y preparando el análisis…";
    result.hidden = true;

    try {
      const response = await fetch(new URL("/api/analyze-document", apiBase), {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Name": encodeURIComponent(selectedFile.name)
        },
        body: selectedFile
      });
      const contentType = response.headers.get("content-type") || "";
      let data;
      if (contentType.includes("application/json")) {
        data = await response.json();
      } else {
        const body = await response.text();
        throw new Error(
          response.status === 404
            ? "El servidor de análisis no está disponible. Despliega la API en Render y vuelve a intentarlo."
            : `El servidor respondió con un error HTTP ${response.status}. ${body.slice(0, 120)}`
        );
      }
      if (!response.ok) throw new Error(data.error || "No se pudo analizar el documento.");

      document.getElementById("resultTitle").textContent = data.analisis.titulo;
      document.getElementById("resultType").textContent = data.analisis.tipo || "Documento";
      document.getElementById("resultSummary").textContent = data.analisis.resumen;
      document.getElementById("resultAudience").textContent = data.analisis.publicoObjetivo || "No especificado";
      document.getElementById("resultText").textContent = data.textoExtraido;
      chips(document.getElementById("resultTopics"), data.analisis.temas || []);
      chips(document.getElementById("resultKeywords"), data.analisis.palabrasClave || []);
      result.hidden = false;
      status.textContent = data.textoTruncado
        ? "Análisis completado. Se utilizó una vista limitada del documento."
        : "Análisis completado.";
    } catch (error) {
      status.textContent = error instanceof TypeError
        ? "No hay conexión con el servidor de análisis. El backend aún no está desplegado o está iniciando."
        : error.message;
      status.className = "status is-error";
    } finally {
      fileInput.disabled = false;
      analyzeButton.disabled = !selectedFile;
    }
  });
})();
