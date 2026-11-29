const SHEET_PARTICIPANTS = "Participants";

function readTable_(sheetName) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet) {
    throw new Error(`Missing sheet tab "${sheetName}".`);
  }
  const values = sheet.getDataRange().getValues();
  const headers = values.shift().map((header) => String(header).trim());
  return { sheet, headers, rows: values };
}

function columnIndex_(table, name) {
  const index = table.headers.indexOf(name);
  if (index < 0) {
    throw new Error(`Missing column "${name}" in tab "${table.sheet.getName()}".`);
  }
  return index;
}

function columnRange_(table, name) {
  return table.sheet.getRange(2, columnIndex_(table, name) + 1, table.rows.length, 1);
}

function cellText_(row, index) {
  return index < 0 ? "" : String(row[index]).trim();
}
