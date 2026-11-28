const gistIdInput = document.querySelector("#gistId");
const gistTokenInput = document.querySelector("#gistToken");
const settings = document.querySelector("#settings");
const jobsContainer = document.querySelector("#jobs");
const status = document.querySelector("#status");
const pendingCount = document.querySelector("#pendingCount");

const filename = "job-copilot-state.json";

function getSettings() {
  return {
    gistId: localStorage.getItem("jobCopilotGistId") || "",
    gistToken: localStorage.getItem("jobCopilotGistToken") || "",
  };
}

async function githubRequest(method, url, body) {
  const { gistToken } = getSettings();
  if (!gistToken) throw new Error("Add your GitHub gist token in Settings.");
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${gistToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`GitHub API ${response.status}: ${await response.text()}`);
  return response.json();
}

async function loadState() {
  const { gistId } = getSettings();
  if (!gistId) {
    settings.classList.remove("hidden");
    jobsContainer.innerHTML = '<p class="empty">Configure the private Gist first.</p>';
    return;
  }

  status.textContent = "Loading…";
  const gist = await githubRequest("GET", `https://api.github.com/gists/${gistId}`);
  let file = gist.files?.[filename];
  if (!file) throw new Error("Gist does not contain job-copilot-state.json.");

  let text = file.content;
  if (text == null) {
    const response = await fetch(file.raw_url);
    text = await response.text();
  }
  render(JSON.parse(text));
  status.textContent = "";
}

async function setJobStatus(state, jobId, nextStatus) {
  const job = state.jobs.find((item) => item.id === jobId);
  if (!job) return;
  job.status = nextStatus;
  state.updated_at = new Date().toISOString();

  const { gistId } = getSettings();
  await githubRequest("PATCH", `https://api.github.com/gists/${gistId}`, {
    files: { [filename]: { content: JSON.stringify(state, null, 2) } },
  });
  await loadState();
}

let currentFilter = "pending";

async function approveAll(state) {
  const pending = state.jobs.filter((job) => job.status === "pending");
  if (!pending.length) return;
  if (!window.confirm(`Approve all ${pending.length} pending jobs for the local Playwright runner?`)) return;

  pending.forEach((job) => { job.status = "approved"; });
  state.updated_at = new Date().toISOString();

  const { gistId } = getSettings();
  status.textContent = "Approving all jobs…";
  await githubRequest("PATCH", `https://api.github.com/gists/${gistId}`, {
    files: { [filename]: { content: JSON.stringify(state, null, 2) } },
  });
  currentFilter = "approved";
  await loadState();
}

function render(state) {
  const pending = state.jobs.filter((job) => job.status === "pending");
  pendingCount.textContent = `${pending.length} pending`;

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.filter === currentFilter);
  });

  const visible = state.jobs
    .filter((job) => job.status === currentFilter)
    .sort((a, b) => b.score - a.score);

  if (!visible.length) {
    jobsContainer.innerHTML = `<p class="empty">No ${currentFilter} jobs.</p>`;
    return;
  }

  jobsContainer.innerHTML = visible
    .map((job) => `
      <article class="job" data-id="${escapeHtml(job.id)}">
        <h2>${escapeHtml(job.title)}</h2>
        <div class="company">${escapeHtml(job.company)} · ${job.score}/100</div>
        <p class="reason">${escapeHtml(job.reasoning)}</p>
        <div class="actions">
          <button class="open" data-action="open" type="button">Open</button>
          ${job.status === "pending" ? '<button class="approve" data-action="approved" type="button">Approve</button><button class="skip" data-action="skipped" type="button">Skip</button>' : ""}
        </div>
      </article>
    `).join("");

  const stateJobs = state;
  jobsContainer.querySelectorAll(".job").forEach((card) => {
    card.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", async () => {
        const action = button.dataset.action;
        const job = stateJobs.jobs.find((item) => item.id === card.dataset.id);
        if (action === "open") {
          window.open(job.url, "_blank", "noopener,noreferrer");
          return;
        }
        status.textContent = "Saving…";
        try {
          await setJobStatus(stateJobs, job.id, action);
        } catch (error) {
          status.textContent = error.message;
        }
      });
    });
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const settingsValues = getSettings();
gistIdInput.value = settingsValues.gistId;
gistTokenInput.value = settingsValues.gistToken;

document.querySelector("#settingsButton").addEventListener("click", () => settings.classList.toggle("hidden"));
document.querySelector("#refreshButton").addEventListener("click", () => loadState().catch((error) => status.textContent = error.message));
document.querySelector("#saveSettings").addEventListener("click", () => {
  localStorage.setItem("jobCopilotGistId", gistIdInput.value.trim());
  localStorage.setItem("jobCopilotGistToken", gistTokenInput.value.trim());
  settings.classList.add("hidden");
  loadState().catch((error) => status.textContent = error.message);
});
document.querySelector("#approveAllButton").addEventListener("click", () => approveAll(getState()).catch((error) => status.textContent = error.message));
document.querySelector("#applyAllButton").addEventListener("click", async () => {
  try {
    const { gistId } = getSettings();
    if (!gistId) throw new Error("Configure the Gist first.");
    const gist = await githubRequest("GET", `https://api.github.com/gists/${gistId}`);
    const file = gist.files?.[filename];
    if (!file) throw new Error("Gist state was not found.");
    let text = file.content;
    if (text == null) {
      const response = await fetch(file.raw_url);
      text = await response.text();
    }
    await approveAll(JSON.parse(text));
  } catch (error) {
    status.textContent = error.message;
  }
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    currentFilter = tab.dataset.filter;
    loadState().catch((error) => status.textContent = error.message);
  });
});

loadState().catch((error) => status.textContent = error.message);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("service-worker.js");
