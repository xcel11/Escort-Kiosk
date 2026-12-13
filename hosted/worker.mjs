const pendingFilter = "escorter IS NULL AND cancelled_at IS NULL";
const selectPending = "SELECT * FROM transactions WHERE " + pendingFilter;
const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  "X-Content-Type-Options": "nosniff",
};
function respond(body, type, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: { ...headers, "Content-Type": type + "; charset=utf-8", ...extra },
  });
}

function json(data, status) {
  return respond(JSON.stringify(data), "application/json", status);
}

async function state(db) {
  const [pending, recent] = await db.batch([
    db.prepare(selectPending),
    db.prepare("SELECT * FROM transactions ORDER BY id DESC LIMIT 25"),
  ]);
  return { pending: pending.results[0] ?? null, rows: recent.results };
}

async function scan(db, path, body) {
  const now = new Date().toISOString();
  const id = body.pending_id;
  let query;
  if (path === "/api/cancel") {
    if (!Number.isSafeInteger(id)) return [409, "There is no pending scan to cancel."];
    query = db.prepare("UPDATE transactions SET cancelled_at = ? WHERE id = ? AND " + pendingFilter)
      .bind(now, id);
  } else {
    const badge = typeof body.badge === "string" ? body.badge.trim() : "";
    if (!badge || badge.length > 128 || /[\p{C}\p{Zl}\p{Zp}]/u.test(badge)) {
      return [400, "The badge must contain 1 to 128 printable characters."];
    }
    if (id === null) {
      query = db.prepare(
        "INSERT INTO transactions (escortee, escortee_at) SELECT ?, ? WHERE NOT EXISTS (" + selectPending + ")",
      ).bind(badge, now);
    } else {
      query = db.prepare(
        "UPDATE transactions SET escorter = ?, escorter_at = ? WHERE id = ? AND escortee <> ? AND " + pendingFilter,
      ).bind(badge, now, id, badge);
    }
    const result = await query.run();
    if (result.meta.changes) return [200, null];
    const current = await db.prepare(selectPending).first();
    if (current && current.id === id && current.escortee === badge) {
      return [400, "Use a different badge for the escorter."];
    }
    return [409, "The transaction changed. Check the prompt and scan again."];
  }
  const result = await query.run();
  return result.meta.changes ? [200, null] : [409, "The transaction changed. Check the prompt."];
}

function quote(value) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}

function spreadsheetBadge(badge) {
  return /^[\s]*[=+\-@]/.test(badge ?? "") ? "'" + badge : badge;
}

async function download(db) {
  const { results } = await db.prepare("SELECT * FROM transactions ORDER BY id DESC").all();
  const rows = [["Transaction ID", "Status", "Escortee badge", "Escortee scan (UTC)",
    "Escorter badge", "Escorter scan (UTC)", "Cancelled at (UTC)"]];
  for (const row of results) {
    const status = row.cancelled_at ? "Cancelled" : row.escorter_at ? "Complete" : "Pending";
    rows.push([row.id, status, spreadsheetBadge(row.escortee), row.escortee_at,
      spreadsheetBadge(row.escorter), row.escorter_at, row.cancelled_at]);
  }
  return respond(rows.map(row => row.map(quote).join(",")).join("\r\n") + "\r\n", "text/csv", 200, {
    "Content-Disposition": 'attachment; filename="escort-log.csv"',
  });
}

export default {
  async fetch(request, { DB }) {
    const path = new URL(request.url).pathname;
    try {
      if (request.method === "GET") {
        if (Object.hasOwn(assets, path)) return respond(...assets[path]);
        if (path === "/api/state") return json(await state(DB));
        if (path === "/log.csv") return await download(DB);
      }
      if (request.method === "POST" && ["/api/scan", "/api/cancel"].includes(path)) {
        if (request.headers.get("X-Escort-Kiosk") !== "1") return json({ error: "Invalid request." }, 403);
        let body;
        try {
          const input = await request.text();
          if (input.length > 4096) throw new Error("Scan request too long");
          body = JSON.parse(input);
          if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
        } catch {
          return json({ error: "Invalid scan request." }, 400);
        }
        const [status, error] = await scan(DB, path, body);
        return json({ ...await state(DB), error }, status);
      }
      return respond("Not found", "text/plain", 404);
    } catch (error) {
      console.error(error);
      return json({ error: "The log is unavailable. Check the current prompt before rescanning." }, 503);
    }
  },
};
