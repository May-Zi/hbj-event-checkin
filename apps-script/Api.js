function doPost(e) {
  const receivedAt = new Date().toISOString();
  try {
    return jsonResponse_({ ...handleRequest_(e, receivedAt), received_at: receivedAt });
  } catch (err) {
    console.error(err);
    return jsonResponse_({ ok: false, error: "server_error", received_at: receivedAt });
  }
}

function handleRequest_(e, receivedAt) {
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (err) {
    return { ok: false, error: "invalid_json" };
  }

  if (!isValidPin_(request.pin)) {
    return { ok: false, error: "invalid_pin" };
  }

  switch (request.action) {
    case "roster":
      return { ok: true, ...rosterPayload_() };
    case "scans":
      return ingestScans_(request, receivedAt);
    default:
      return { ok: false, error: "unknown_action" };
  }
}

function isValidPin_(pin) {
  const expected = PropertiesService.getScriptProperties().getProperty("SCANNER_PIN");
  return Boolean(expected) && typeof pin === "string" && pin === expected;
}

function rosterPayload_() {
  const timeZone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();

  const rooms = tableObjects_(readTable_(SHEET_ROOMS), ["room_id", "name"]).map((room) => ({
    room_id: String(room.room_id).trim(),
    name: String(room.name).trim(),
  }));

  const sessions = tableObjects_(readTable_(SHEET_SESSIONS), ["session_id", "label", "starts_at"]).map(
    (session) => ({
      session_id: String(session.session_id).trim(),
      label: String(session.label).trim(),
      starts_at: formatStartsAt_(session.starts_at, timeZone),
    })
  );

  const roster = tableObjects_(readTable_(SHEET_PARTICIPANTS), ["code", "first_name", "team_id", "room"])
    .filter((person) => String(person.code).trim() !== "")
    .map((person) => ({
      code: String(person.code).trim(),
      first_name: String(person.first_name).trim(),
      team_id: String(person.team_id).trim(),
      room: String(person.room).trim(),
    }));

  return { rooms, sessions, roster };
}

// A time-only cell comes back as a Date on 30 Dec 1899, so it is sent as "HH:mm".
// A full date-time is sent as an ISO timestamp.
function formatStartsAt_(value, timeZone) {
  if (!(value instanceof Date)) return String(value).trim();
  if (value.getFullYear() < 1900) return Utilities.formatDate(value, timeZone, "HH:mm");
  return Utilities.formatDate(value, timeZone, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}
