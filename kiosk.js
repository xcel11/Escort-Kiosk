const field = document.querySelector("#badge");
const submit = document.querySelector("#submit");
const cancel = document.querySelector("#cancel");
const message = document.querySelector("#message");
const log = document.querySelector("#log");
const timeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "medium",
});
let pendingId = null;

function announce(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function setReady(ready) {
  field.disabled = submit.disabled = cancel.disabled = !ready;
  if (ready) field.focus();
}

function render({ pending, rows }) {
  pendingId = pending?.id ?? null;
  document.querySelector("#scan-title").textContent = pending
    ? "Scan escorter badge"
    : "Scan escortee badge";
  document.querySelector("#instruction").textContent = pending
    ? "A different employee scans to complete the transaction."
    : "The employee being escorted scans first.";
  document.querySelector("#first-step").toggleAttribute("aria-current", !pending);
  document.querySelector("#second-step").toggleAttribute("aria-current", Boolean(pending));
  document.querySelector("[aria-current]").setAttribute("aria-current", "step");
  cancel.hidden = !pending;
  log.replaceChildren();

  if (!rows.length) {
    const cell = log.insertRow().insertCell();
    cell.colSpan = 5;
    cell.className = "empty";
    cell.textContent = "No badge scans recorded yet.";
  }
  for (const row of rows) {
    const tr = log.insertRow();
    const status = row.cancelled_at ? "Cancelled" : row.escorter_at ? "Complete" : "Pending";
    tr.insertCell().textContent = row.escortee;
    tr.insertCell().textContent = timeFormat.format(new Date(row.escortee_at));
    tr.insertCell().textContent = row.escorter ?? "—";
    tr.insertCell().textContent = row.escorter_at ? timeFormat.format(new Date(row.escorter_at)) : "—";
    const tag = document.createElement("span");
    tag.className = "status " + status.toLowerCase();
    tag.textContent = status;
    tr.insertCell().append(tag);
  }
}

async function refresh() {
  const response = await fetch("/api/state");
  if (!response.ok) throw new Error("Log unavailable");
  render(await response.json());
  setReady(true);
}

async function record(action, values) {
  const originalId = pendingId;
  setReady(false);
  try {
    const response = await fetch("/api/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Escort-Kiosk": "1" },
      body: JSON.stringify({ pending_id: originalId, ...values }),
    });
    const data = await response.json();
    if (!data.rows) throw new Error("Log unavailable");
    render(data);
    if (!response.ok) {
      announce(data.error, true);
    } else if (action === "cancel") {
      announce("Transaction cancelled.");
    } else {
      announce(originalId ? "Transaction saved." : "Escortee scan recorded.");
    }
    setReady(true);
  } catch {
    try {
      await refresh();
      announce("The scan result could not be confirmed. Check the transaction log before continuing.", true);
    } catch {
      announce("The log is unavailable. Refresh this page to reconnect.", true);
    }
  }
}

document.querySelector("#scan-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (field.disabled) return;
  const badge = field.value;
  field.value = "";
  record("scan", { badge });
});

cancel.addEventListener("click", () => {
  if (window.confirm("Cancel this transaction? The escortee scan will stay in the log.")) {
    field.value = "";
    record("cancel", {});
  } else {
    field.focus();
  }
});

refresh().catch(() => announce("The log is unavailable. Refresh this page to reconnect.", true));
