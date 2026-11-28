(() => {
  "use strict";

  const STORAGE_KEY = "quimica-learning-mvp-v1";
  const PASS_SCORE = 80;
  const SYLLABUS_FORMATS = new Set([".pdf", ".docx", ".txt", ".md"]);
  const MAX_FILE_BYTES = 10 * 1024 * 1024;
  const apiBase = window.DOCUMENT_ANALYZER_API_URL ||
    (window.location.hostname.endsWith(".github.io")
      ? "https://proyectomruv-api.onrender.com"
      : window.location.origin);
  const $ = id => document.getElementById(id);
  const appStatus = $("appStatus");
  const syllabusFile = $("syllabusFile");
  const importButton = $("importButton");
  let state;
  let activeCourseId = null;
  let activeWeekIndex = 0;

  function initialState() {
    return { student: null, courses: [] };
  }

  function loadState() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return initialState();
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.courses)) {
      throw new Error("Los datos guardados no tienen el formato esperado. Borra los datos del sitio para empezar de nuevo.");
    }
    return parsed;
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function showStatus(message, isError) {
    appStatus.textContent = message;
    appStatus.className = isError ? "notice notice--error" : "notice";
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function escapeText(value) {
    return typeof value === "string" ? value : "";
  }

  function courseWeeks(course) {
    return course.proposal.semanas;
  }

  function weekTopics(week) {
    return Array.isArray(week.temas) && week.temas.length
      ? week.temas
      : [week.titulo];
  }

  function completedWeeks(course) {
    return Object.values(course.progress || {}).filter(item => item && item.passed).length;
  }

  function renderProfile() {
    const student = state.student;
    $("profileSummary").textContent = student
      ? `${student.name} · ${student.code}`
      : "Sin registrar";
    $("studentCode").value = student ? student.code : "";
    $("studentName").value = student ? student.name : "";
    $("studentEmail").value = student ? student.email : "";
  }

  function renderCourses() {
    const list = $("courseList");
    list.replaceChildren();
    $("courseCount").textContent = `${state.courses.length} ${state.courses.length === 1 ? "curso" : "cursos"}`;
    $("emptyCourses").hidden = state.courses.length > 0;

    state.courses.forEach(course => {
      const weeks = courseWeeks(course);
      const done = completedWeeks(course);
      const card = document.createElement("article");
      card.className = "course-card";

      const eyebrow = document.createElement("p");
      eyebrow.className = "eyebrow";
      eyebrow.textContent = `${weeks.length} semanas · ${course.sourceName}`;
      const heading = document.createElement("h3");
      heading.textContent = escapeText(course.proposal.titulo);
      const description = document.createElement("p");
      description.className = "muted";
      description.textContent = escapeText(course.proposal.descripcion);
      const progress = document.createElement("p");
      progress.className = "course-card__progress";
      progress.textContent = `${done} de ${weeks.length} semanas aprobadas`;
      const open = document.createElement("button");
      open.type = "button";
      open.className = "button button--primary";
      open.textContent = "Continuar aprendiendo";
      open.addEventListener("click", () => openCourse(course.id));

      card.append(eyebrow, heading, description, progress, open);
      list.append(card);
    });
  }

  function getActiveCourse() {
    return state.courses.find(course => course.id === activeCourseId) || null;
  }

  function isWeekUnlocked(course, index) {
    if (index === 0) return true;
    return Boolean(course.progress[String(index - 1)] && course.progress[String(index - 1)].passed);
  }

  function openCourse(courseId) {
    const course = state.courses.find(item => item.id === courseId);
    if (!course) return;
    activeCourseId = courseId;
    const firstUnpassed = courseWeeks(course).findIndex((week, index) =>
      isWeekUnlocked(course, index) &&
      !(course.progress[String(index)] && course.progress[String(index)].passed)
    );
    activeWeekIndex = firstUnpassed >= 0 ? firstUnpassed : courseWeeks(course).length - 1;
    $("courseWorkspace").hidden = false;
    $("courseTitle").textContent = escapeText(course.proposal.titulo);
    $("courseDescription").textContent = escapeText(course.proposal.descripcion);
    renderCourse();
    $("courseWorkspace").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderCourse() {
    const course = getActiveCourse();
    if (!course) return;
    const weeks = courseWeeks(course);
    const done = completedWeeks(course);
    const percent = weeks.length ? Math.round((done / weeks.length) * 100) : 0;
    $("progressText").textContent = `${percent}% completado · ${done}/${weeks.length} semanas`;
    $("progressBar").style.width = `${percent}%`;
    const points = Object.values(course.progress || {}).reduce((sum, item) =>
      sum + (item && item.passed ? 100 : 0), 0);
    $("coursePoints").textContent = `${points} puntos`;

    const weekList = $("weekList");
    weekList.replaceChildren();
    weeks.forEach((week, index) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      const progress = course.progress[String(index)];
      const unlocked = isWeekUnlocked(course, index);
      button.type = "button";
      button.disabled = !unlocked;
      button.className = [
        "week-button",
        index === activeWeekIndex ? "is-active" : "",
        progress && progress.passed ? "is-complete" : ""
      ].filter(Boolean).join(" ");
      button.textContent = `${progress && progress.passed ? "✓ " : unlocked ? "" : "🔒 "}${week.numero}. ${week.titulo}`;
      button.addEventListener("click", () => {
        activeWeekIndex = index;
        renderCourse();
      });
      item.append(button);
      weekList.append(item);
    });
    renderWeek(course, weeks[activeWeekIndex]);
  }

  function appendTextItems(container, values, ordered) {
    container.replaceChildren();
    (Array.isArray(values) ? values : []).forEach(value => {
      const item = document.createElement("li");
      item.textContent = escapeText(value);
      container.append(item);
    });
    if (!container.childElementCount) {
      const empty = document.createElement("li");
      empty.textContent = "El sílabo no proporcionó este contenido.";
      empty.className = "muted";
      container.append(empty);
    }
    if (ordered) container.setAttribute("aria-label", "Contenido ordenado");
  }

  function renderWeek(course, week) {
    if (!week) return;
    const progress = course.progress[String(activeWeekIndex)];
    $("weekLabel").textContent = `Semana ${week.numero}`;
    $("weekTitle").textContent = escapeText(week.titulo);
    $("weekStatus").textContent = progress && progress.passed ? `Aprobada · ${progress.bestScore}%` : "En progreso";
    $("topicChips").replaceChildren();
    weekTopics(week).forEach(topic => {
      const chip = document.createElement("span");
      chip.className = "topic-chip";
      chip.textContent = escapeText(topic);
      $("topicChips").append(chip);
    });
    $("theoryContent").textContent = escapeText(week.marcoTeorico);
    $("guidedExample").textContent = escapeText(week.ejemploGuiado);
    appendTextItems($("solvedExamples"), week.ejemplosResueltos, true);
    appendTextItems($("conceptQuestions"), week.preguntasConceptuales, true);
    appendTextItems($("learningObjectives"), week.objetivosAprendizaje, false);
    renderAssessment(week, progress);
  }

  function assessmentItems(week) {
    const exercises = [
      ...(week.ejerciciosBasicos || []),
      ...(week.ejerciciosIntermedios || [])
    ].slice(0, 5);
    const solutions = (week.soluciones || []).slice(0, 5);
    return exercises.map((exercise, index) => ({
      prompt: exercise,
      solution: solutions[index] || "Revisa el marco teórico y desarrolla el procedimiento con los datos del enunciado."
    }));
  }

  function renderAssessment(week, progress) {
    const container = $("assessmentQuestions");
    container.replaceChildren();
    $("assessmentResult").hidden = true;
    const items = assessmentItems(week);
    items.forEach((item, index) => {
      const field = document.createElement("fieldset");
      field.className = "exercise";
      const legend = document.createElement("legend");
      legend.textContent = `Ejercicio ${index + 1}`;
      const prompt = document.createElement("p");
      prompt.textContent = item.prompt;
      const answerLabel = document.createElement("label");
      answerLabel.textContent = "Tu desarrollo";
      const answer = document.createElement("textarea");
      answer.rows = 3;
      answer.required = true;
      answer.dataset.answer = String(index);
      answer.placeholder = "Escribe tus pasos y resultado antes de consultar la solución.";
      answerLabel.append(answer);
      const details = document.createElement("details");
      details.className = "solution";
      const summary = document.createElement("summary");
      summary.textContent = "Mostrar solución modelo";
      const solution = document.createElement("p");
      solution.textContent = item.solution;
      details.append(summary, solution);
      const selfCheck = document.createElement("label");
      selfCheck.className = "self-check";
      const select = document.createElement("select");
      select.required = true;
      select.dataset.rating = String(index);
      select.innerHTML = '<option value="">Compara y elige…</option><option value="1">Lo resolví correctamente</option><option value="0.5">Lo resolví parcialmente</option><option value="0">Necesito repasar</option>';
      selfCheck.append("Autoevaluación ", select);
      field.append(legend, prompt, answerLabel, details, selfCheck);
      container.append(field);
    });

    $("submitAssessment").disabled = items.length < 5;
    $("submitAssessment").textContent = progress && progress.passed ? "Reintentar evaluación" : "Calcular resultado";
    if (items.length < 5) {
      const note = document.createElement("p");
      note.className = "notice notice--error";
      note.textContent = "El material generado no contiene cinco ejercicios; esta semana no se puede evaluar.";
      container.append(note);
    }
  }

  function submitAssessment() {
    const course = getActiveCourse();
    if (!course) return;
    const answers = Array.from(document.querySelectorAll("[data-answer]"));
    const ratings = Array.from(document.querySelectorAll("[data-rating]"));
    if (answers.length !== 5 || ratings.length !== 5 ||
        answers.some(field => !field.value.trim()) ||
        ratings.some(field => field.value === "")) {
      showStatus("Completa los cinco desarrollos y su autoevaluación antes de calcular el resultado.", true);
      return;
    }
    const score = Math.round(ratings.reduce((sum, field) => sum + Number(field.value), 0) * 20);
    const key = String(activeWeekIndex);
    const previous = course.progress[key] || { passed: false, bestScore: 0 };
    const passed = score >= PASS_SCORE;
    const now = new Date().toISOString();
    course.progress[key] = {
      passed: previous.passed || passed,
      bestScore: Math.max(previous.bestScore || 0, score),
      lastScore: score,
      assessedAt: now,
      passedAt: previous.passedAt || (passed ? now : null)
    };
    if (passed && !previous.passed) {
      course.points = (course.points || 0) + 100;
      course.experience = (course.experience || 0) + 50;
    }
    saveState();
    renderCourse();
    renderCourses();
    const result = $("assessmentResult");
    result.hidden = false;
    result.className = passed ? "assessment-result is-pass" : "assessment-result is-review";
    result.textContent = passed
      ? `Resultado: ${score}%. Semana aprobada; se desbloquea el siguiente contenido.`
      : `Resultado: ${score}%. Necesitas 80% para desbloquear la siguiente semana. Repasa las soluciones e inténtalo otra vez.`;
    showStatus(passed ? "Evaluación guardada. Tu avance quedó actualizado." : "Evaluación guardada. Puedes repasar y volver a intentarlo.", false);
  }

  function validateProposal(proposal) {
    return proposal && typeof proposal.titulo === "string" &&
      typeof proposal.descripcion === "string" &&
      Array.isArray(proposal.semanas) && proposal.semanas.length > 0 &&
      proposal.semanas.every((week, index) =>
        week && week.numero === index + 1 && typeof week.titulo === "string" &&
        Array.isArray(week.temas)
      );
  }

  async function importSyllabus(event) {
    event.preventDefault();
    const file = syllabusFile.files[0];
    if (!file) return;
    const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!SYLLABUS_FORMATS.has(extension)) {
      showStatus("Formato no compatible. Usa PDF, DOCX, TXT o MD.", true);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      showStatus("El sílabo supera el límite de 10 MB.", true);
      return;
    }
    if (!state.student) {
      showStatus("Guarda primero los datos del estudiante para asociar el curso a tu perfil.", true);
      return;
    }
    importButton.disabled = true;
    showStatus("Extrayendo el sílabo y generando la estructura semanal…", false);
    try {
      const response = await fetch(new URL("/api/generate-syllabus", apiBase), {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Name": encodeURIComponent(file.name)
        },
        body: file
      });
      if (!(response.headers.get("content-type") || "").includes("application/json")) {
        throw new Error(`El servidor respondió con un formato inesperado (HTTP ${response.status}).`);
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `No se pudo procesar el sílabo (HTTP ${response.status}).`);
      if (!validateProposal(data.propuesta)) {
        throw new Error("La respuesta del servicio no contiene una estructura semanal válida.");
      }
      state.courses.unshift({
        id: makeId(),
        sourceName: file.name,
        importedAt: new Date().toISOString(),
        proposal: data.propuesta,
        progress: {},
        points: 0,
        experience: 0
      });
      saveState();
      renderCourses();
      $("syllabusForm").reset();
      $("selectedSyllabus").textContent = "Ningún archivo seleccionado";
      showStatus(data.textoTruncado
        ? "Curso creado; el análisis usó una versión limitada del texto del sílabo."
        : "Curso creado y organizado según el orden del sílabo.", false);
    } catch (error) {
      showStatus(error instanceof TypeError
        ? "No se pudo conectar con la API. Comprueba el despliegue en Render."
        : error.message, true);
    } finally {
      importButton.disabled = !syllabusFile.files.length;
    }
  }

  $("profileForm").addEventListener("submit", event => {
    event.preventDefault();
    state.student = {
      code: $("studentCode").value.trim(),
      name: $("studentName").value.trim(),
      email: $("studentEmail").value.trim().toLowerCase()
    };
    saveState();
    renderProfile();
    showStatus("Perfil guardado en este navegador.", false);
  });

  syllabusFile.addEventListener("change", () => {
    const file = syllabusFile.files[0];
    $("selectedSyllabus").textContent = file ? `${file.name} · ${Math.ceil(file.size / 1024)} KB` : "Ningún archivo seleccionado";
    importButton.disabled = !file;
  });
  $("syllabusForm").addEventListener("submit", importSyllabus);
  $("closeCourse").addEventListener("click", () => {
    $("courseWorkspace").hidden = true;
    activeCourseId = null;
  });
  $("submitAssessment").addEventListener("click", submitAssessment);

  try {
    state = loadState();
    renderProfile();
    renderCourses();
  } catch (error) {
    state = initialState();
    showStatus(error.message, true);
  }
})();
