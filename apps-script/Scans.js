const SHEET_SCANS = "Scans";

const SCAN_COLUMNS = [
  "received_at",
  "batch_id",
  "device_id",
  "volunteer",
  "scan_id",
  "code",
  "room",
  "scanned_at",
  "result",
  "method",
];

const MAX_SCANS_PER_BATCH = 200;
const MAX_FIELD_LENGTH = 100;

// Appends a batch to the Scans tab exactly as received, one row per scan.
// Resent batches append duplicate rows; processing deduplicates by scan_id.
function ingestScans_(request, receivedAt) {
  const scans = Array.isArray(request.scans) ? request.scans : [];
  if (scans.length > MAX_SCANS_PER_BATCH) {
    return { ok: false, error: "batch_too_large" };
  }

  const valid = scans.filter((scan) => scan && typeof scan.scan_id === "string" && scan.scan_id !== "");
  const rows = valid.map((scan) => [
    receivedAt,
    request.batch_id,
    request.device_id,
    request.volunteer,
    scan.scan_id,
    scan.code,
    scan.room,
    scan.scanned_at,
    scan.result,
    scan.method,
  ].map(cleanField_));

  if (rows.length > 0) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20 * 1000)) {
      return { ok: false, error: "busy" };
    }
    try {
      const sheet = scansSheet_();
      const range = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, SCAN_COLUMNS.length);
      range.setNumberFormat("@");
      range.setValues(rows);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }

  return {
    ok: true,
    batch_id: cleanField_(request.batch_id),
    received: valid.map((scan) => scan.scan_id),
  };
}

// Values are stored as text. A leading apostrophe stops Sheets from treating
// client-supplied text as a formula.
function cleanField_(value) {
  if (value === null || value === undefined) return "";
  const text = String(value).slice(0, MAX_FIELD_LENGTH);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

// Creates the Scans tab on first use, protected so only the owner (the account
// the web app runs as) can edit it.
function scansSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const existing = spreadsheet.getSheetByName(SHEET_SCANS);
  if (existing) return existing;

  const sheet = spreadsheet.insertSheet(SHEET_SCANS);
  sheet.getRange(1, 1, 1, SCAN_COLUMNS.length).setValues([SCAN_COLUMNS]).setFontWeight("bold");
  sheet.setFrozenRows(1);

  const protection = sheet.protect().setDescription("Scan log: written by the web app only");
  protection.removeEditors(protection.getEditors());
  if (protection.canDomainEdit()) protection.setDomainEdit(false);

  return sheet;
}
