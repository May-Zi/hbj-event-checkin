const CODE_LENGTH = 10;

// Crockford base32: no I, L, O or U, so codes stay unambiguous if typed by hand.
// Every character is in the QR alphanumeric set, which keeps the QR code small.
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function generateMissingCodes() {
  runExclusively_(() => {
    const table = readTable_(SHEET_PARTICIPANTS);
    if (table.rows.length === 0) return "No participants found.";

    const codeIndex = columnIndex_(table, "code");
    const firstNameIndex = columnIndex_(table, "first_name");

    const existing = table.rows.map((row) => cellText_(row, codeIndex)).filter(Boolean);
    const duplicates = existing.filter((code, i) => existing.indexOf(code) !== i);
    const used = new Set(existing);

    let created = 0;
    const codes = table.rows.map((row) => {
      const current = cellText_(row, codeIndex);
      if (current || cellText_(row, firstNameIndex) === "") return [current];
      let code;
      do {
        code = randomCode_();
      } while (used.has(code));
      used.add(code);
      created += 1;
      return [code];
    });

    const range = columnRange_(table, "code");
    range.setNumberFormat("@");
    range.setValues(codes);

    const lines = [`Created ${created} new code(s). ${existing.length} existing code(s) left unchanged.`];
    if (duplicates.length > 0) {
      lines.push(`Warning: duplicate existing codes: ${[...new Set(duplicates)].join(", ")}`);
    }
    return lines.join("\n\n");
  });
}

function randomCode_() {
  const bits = randomBits_(CODE_LENGTH * 5);
  let code = "";
  for (let i = 0; i < bits.length; i += 5) {
    code += CODE_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  }
  return code;
}

// Utilities.getUuid() returns a random (version 4) UUID. Its version and variant
// nibbles are fixed, so they are skipped and only the random nibbles are used.
function randomBits_(count) {
  let bits = "";
  while (bits.length < count) {
    const hex = Utilities.getUuid().replace(/-/g, "");
    for (let i = 0; i < hex.length; i += 1) {
      if (i === 12 || i === 16) continue;
      bits += parseInt(hex[i], 16).toString(2).padStart(4, "0");
    }
  }
  return bits.slice(0, count);
}
