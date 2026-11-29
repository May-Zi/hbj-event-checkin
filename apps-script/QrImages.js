const QR_FOLDER_NAME = "QR codes";
const QR_ERROR_CORRECTION = "M";
const QR_PIXELS_PER_MODULE = 20;
const QR_QUIET_ZONE_MODULES = 4;

// Apps Script stops a run after 6 minutes. Stop starting new images well before that.
const QR_RUN_BUDGET_MS = 5 * 60 * 1000;

function generateMissingQrImages() {
  runExclusively_(() => {
    const started = Date.now();
    const table = readTable_(SHEET_PARTICIPANTS);
    if (table.rows.length === 0) return "No participants found.";

    const codeIndex = columnIndex_(table, "code");
    const linkIndex = columnIndex_(table, "qr_link");
    const folder = qrFolder_();
    const filesByName = existingFilesByName_(folder);

    const links = table.rows.map((row) => [cellText_(row, linkIndex)]);
    let created = 0;
    let reused = 0;
    let remaining = 0;

    try {
      table.rows.forEach((row, i) => {
        const code = cellText_(row, codeIndex);
        if (!code || links[i][0]) return;
        if (Date.now() - started > QR_RUN_BUDGET_MS) {
          remaining += 1;
          return;
        }
        const name = `${code}.png`;
        let file = filesByName.get(name);
        if (file) {
          reused += 1;
        } else {
          file = folder.createFile(qrPngBlob_(code, name));
          created += 1;
        }
        links[i] = [file.getUrl()];
      });
    } finally {
      columnRange_(table, "qr_link").setValues(links);
    }

    const lines = [`Created ${created} QR image(s) in "${QR_FOLDER_NAME}".`];
    if (reused > 0) lines.push(`Linked ${reused} image(s) that already existed in the folder.`);
    if (remaining > 0) lines.push(`Stopped early to stay within the time limit. Run it again for the remaining ${remaining}.`);
    return lines.join("\n\n");
  });
}

function qrFolder_() {
  const spreadsheetFile = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
  const parents = spreadsheetFile.getParents();
  const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  const matches = parent.getFoldersByName(QR_FOLDER_NAME);
  return matches.hasNext() ? matches.next() : parent.createFolder(QR_FOLDER_NAME);
}

function existingFilesByName_(folder) {
  const files = new Map();
  const iterator = folder.getFiles();
  while (iterator.hasNext()) {
    const file = iterator.next();
    files.set(file.getName(), file);
  }
  return files;
}

function qrPngBlob_(code, name) {
  const qr = qrcode(0, QR_ERROR_CORRECTION);
  qr.addData(code, "Alphanumeric");
  qr.make();

  const modules = qr.getModuleCount();
  const size = (modules + 2 * QR_QUIET_ZONE_MODULES) * QR_PIXELS_PER_MODULE;
  const isDarkPixel = (x, y) => {
    const column = Math.floor(x / QR_PIXELS_PER_MODULE) - QR_QUIET_ZONE_MODULES;
    const row = Math.floor(y / QR_PIXELS_PER_MODULE) - QR_QUIET_ZONE_MODULES;
    return row >= 0 && row < modules && column >= 0 && column < modules && qr.isDark(row, column);
  };

  return Utilities.newBlob(toSignedBytes_(encodeMonochromePng_(size, isDarkPixel)), "image/png", name);
}
