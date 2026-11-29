// IndexedDB storage. Every scan is written here before anything else happens,
// and stays here (marked sent or not) so it can always be exported.

const DB_NAME = "hbj-checkin";
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("kv");
        const scans = db.createObjectStore("scans", { keyPath: "scan_id" });
        scans.createIndex("sent", "sent");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return dbPromise;
}

function runTransaction(storeNames, mode, work) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        let result;
        work(tx, (value) => {
          result = value;
        });
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

export function getValue(key) {
  return runTransaction("kv", "readonly", (tx, setResult) => {
    tx.objectStore("kv").get(key).onsuccess = (event) => setResult(event.target.result);
  });
}

export function setValue(key, value) {
  return runTransaction("kv", "readwrite", (tx) => {
    tx.objectStore("kv").put(value, key);
  });
}

// Assigns the next scan_id from a per-device counter in the same transaction
// that stores the scan, so ids never repeat.
export function addScan(deviceId, fields) {
  return runTransaction(["kv", "scans"], "readwrite", (tx, setResult) => {
    const kv = tx.objectStore("kv");
    kv.get("scan_counter").onsuccess = (event) => {
      const next = (event.target.result || 0) + 1;
      kv.put(next, "scan_counter");
      const scan = { ...fields, scan_id: `${deviceId}-${next}`, sent: 0, sent_at: "" };
      tx.objectStore("scans").add(scan);
      setResult(scan);
    };
  });
}

export function unsentScans(limit) {
  return runTransaction("scans", "readonly", (tx, setResult) => {
    tx.objectStore("scans").index("sent").getAll(IDBKeyRange.only(0), limit).onsuccess = (event) =>
      setResult(event.target.result);
  });
}

export function countUnsent() {
  return runTransaction("scans", "readonly", (tx, setResult) => {
    tx.objectStore("scans").index("sent").count(IDBKeyRange.only(0)).onsuccess = (event) =>
      setResult(event.target.result);
  });
}

export function markSent(scanIds, sentAt) {
  return runTransaction("scans", "readwrite", (tx) => {
    const store = tx.objectStore("scans");
    scanIds.forEach((scanId) => {
      store.get(scanId).onsuccess = (event) => {
        const scan = event.target.result;
        if (scan && !scan.sent) store.put({ ...scan, sent: 1, sent_at: sentAt });
      };
    });
  });
}

export function allScans() {
  return runTransaction("scans", "readonly", (tx, setResult) => {
    tx.objectStore("scans").getAll().onsuccess = (event) => setResult(event.target.result);
  });
}
