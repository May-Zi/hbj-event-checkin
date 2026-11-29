function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Check-in")
    .addItem("Generate missing codes", "generateMissingCodes")
    .addItem("Generate missing QR images", "generateMissingQrImages")
    .addToUi();
}

function runExclusively_(task) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10 * 1000)) {
    SpreadsheetApp.getUi().alert("Another Check-in task is already running. Try again shortly.");
    return;
  }
  try {
    SpreadsheetApp.getUi().alert(task());
  } finally {
    lock.releaseLock();
  }
}
