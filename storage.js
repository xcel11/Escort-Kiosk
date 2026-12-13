const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("escort-kiosk-log", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("transactions", { keyPath: "id", autoIncrement: true });
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transact(mode, operation) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("transactions", mode);
    const store = transaction.objectStore("transactions");
    let value;
    transaction.oncomplete = () => resolve(value);
    transaction.onabort = () => reject(transaction.error ?? new Error("Transaction aborted"));
    operation(store, result => { value = result; });
  });
}

function readRows(store, limit, done) {
  const rows = [];
  const request = store.openCursor(null, "prev");
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) {
      done(rows);
      return;
    }
    rows.push(cursor.value);
    if (rows.length === limit) done(rows);
    else cursor.continue();
  };
}

function getState(store, done) {
  readRows(store, 25, rows => {
    const latest = rows[0];
    const pending = latest && !latest.escorter_at && !latest.cancelled_at ? latest : null;
    done({ pending, rows });
  });
}

function loadState() {
  return transact("readonly", getState);
}

function saveScan(action, originalId, badge) {
  return transact("readwrite", (store, done) => {
    getState(store, ({ pending }) => {
      let error;
      if ((pending?.id ?? null) !== originalId) {
        error = "The transaction changed. Check the prompt and scan again.";
      } else if (action === "cancel") {
        if (pending) store.put({ ...pending, cancelled_at: new Date().toISOString() });
        else error = "There is no pending scan to cancel.";
      } else {
        const code = badge.trim();
        const now = new Date().toISOString();
        if (!code || code.length > 128 || /[\p{C}\p{Zl}\p{Zp}]/u.test(code)) {
          error = "The badge must contain 1 to 128 printable characters.";
        } else if (!pending) {
          store.add({ escortee: code, escortee_at: now });
        } else if (pending.escortee === code) {
          error = "Use a different badge for the escorter.";
        } else {
          store.put({ ...pending, escorter: code, escorter_at: now });
        }
      }
      getState(store, state => done({ ...state, error }));
    });
  });
}

function csvCell(value) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}

function badgeCell(value) {
  return csvCell(/^[=+\-@]/.test(value ?? "") ? "'" + value : value);
}

async function exportLog() {
  const rows = await transact("readonly", (store, done) => readRows(store, Infinity, done));
  const headings = ["Transaction ID", "Status", "Escortee badge", "Escortee scan (UTC)",
    "Escorter badge", "Escorter scan (UTC)", "Cancelled at (UTC)"];
  const lines = [headings.map(csvCell).join(",")];
  for (const row of rows) {
    const status = row.cancelled_at ? "Cancelled" : row.escorter_at ? "Complete" : "Pending";
    lines.push([csvCell(row.id), csvCell(status), badgeCell(row.escortee), csvCell(row.escortee_at),
      badgeCell(row.escorter), csvCell(row.escorter_at), csvCell(row.cancelled_at)].join(","));
  }
  const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "escort-log.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
