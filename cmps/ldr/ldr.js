const COMPONENT_URL = new URL("./ldr.html", import.meta.url);

let elements = {};
let nextTaskId = 0;

const activeTasks = new Map();

export async function initLoader() {
  const response = await fetch(COMPONENT_URL);

  if (!response.ok) {
    throw new Error("Failed to load Kairo loader component");
  }

  const html = await response.text();

  const container = document.getElementById("app-loader");

  if (!container) {
    throw new Error("Loader container not found");
  }

  container.innerHTML = html;

  const find = (name) =>
    container.querySelector(`[data-loader="${name}"]`);

  elements = {
    root: find("root"),
    title: find("title"),
    message: find("message"),
    track: find("track"),
    progress: find("progress"),
    percentage: find("percentage")
  };

  if (Object.values(elements).some((element) => !element)) {
    throw new Error("Invalid loader component markup");
  }

  render();

  return true;
}

function render() {
  if (!elements.root) return;

  const tasks = [...activeTasks.values()];
  const isLoading = tasks.length > 0;

  elements.root.classList.toggle("is-hidden", !isLoading);

  if (!isLoading) return;

  // Display the most recently updated loading task.
  const task = tasks[tasks.length - 1];

  elements.message.textContent = task.message;

  if (task.progress === null) {
    // Indeterminate progress.
    elements.track.classList.remove("is-determinate");
    elements.track.removeAttribute("aria-valuenow");
    elements.percentage.hidden = true;
  } else {
    // Determinate progress.
    elements.track.classList.add("is-determinate");

    elements.progress.style.width = `${task.progress}%`;

    elements.track.setAttribute(
      "aria-valuenow",
      String(task.progress)
    );

    elements.percentage.textContent = `${task.progress}%`;
    elements.percentage.hidden = false;
  }
}

// Start an independently tracked loading task.
export function beginLoading(message = "Loading...") {
  const id = ++nextTaskId;

  activeTasks.set(id, {
    message,
    progress: null
  });

  render();

  let finished = false;

  return {
    update(message, progress = null) {
      if (finished || !activeTasks.has(id)) return;

      const task = activeTasks.get(id);

      if (message) {
        task.message = message;
      }

      task.progress =
        typeof progress === "number"
          ? Math.min(100, Math.max(0, Math.round(progress)))
          : null;

      render();
    },

    done() {
      if (finished) return;

      finished = true;
      activeTasks.delete(id);

      render();
    }
  };
}

// Convenient wrapper for asynchronous operations.
export async function withLoading(message, callback) {
  const task = beginLoading(message);

  try {
    return await callback(task);
  } finally {
    task.done();
  }
}

