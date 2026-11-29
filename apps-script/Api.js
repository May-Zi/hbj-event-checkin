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

// Only these fields ever leave the spreadsheet. affiliation and room are optional
// columns; without them the scanner shows no affiliation and skips the room check.
function rosterPayload_() {
  const table = readTable_(SHEET_PARTICIPANTS);
  const codeIndex = columnIndex_(table, "code");
  const firstNameIndex = columnIndex_(table, "first_name");
  const affiliationIndex = table.headers.indexOf("affiliation");
  const roomIndex = table.headers.indexOf("room");

  const roster = table.rows
    .filter((row) => cellText_(row, codeIndex) !== "")
    .map((row) => ({
      code: cellText_(row, codeIndex),
      first_name: cellText_(row, firstNameIndex),
      affiliation: cellText_(row, affiliationIndex),
      room: cellText_(row, roomIndex),
    }));

  return { roster };
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}
