// Background upload loop. Sends unsent scans in batches, marks them sent only
// when their scan_id comes back in `received`, and backs off on failure.

import { postJson } from "./api.js";
import { countUnsent, markSent, unsentScans } from "./store.js";

const BATCH_SIZE = 50;
const INTERVAL_MS = 3 * 1000;
const MAX_BACKOFF_MS = 30 * 1000;

let options = null;
let timer = null;
let running = false;
let paused = false;
let backoffMs = INTERVAL_MS;

export function startSync(syncOptions) {
  options = syncOptions;
  window.addEventListener("online", syncNow);
  schedule(0);
}

export function syncNow() {
  paused = false;
  schedule(0);
}

function schedule(delayMs) {
  clearTimeout(timer);
  timer = setTimeout(run, delayMs);
}

async function run() {
  if (running || paused) return;
  running = true;
  let nextDelay = INTERVAL_MS;
  let state = "ok";

  try {
    const pending = await unsentScans(BATCH_SIZE);
    if (pending.length > 0) {
      const { pin, deviceId } = options.getCredentials();
      const volunteer = pending[0].volunteer;
      const batch = pending.filter((scan) => scan.volunteer === volunteer);
      const response = await postJson({
        action: "scans",
        pin,
        device_id: deviceId,
        volunteer,
        batch_id: `${deviceId}-b${Date.now()}`,
        scans: batch.map(({ scan_id, code, room, scanned_at, result, method }) => ({
          scan_id,
          code,
          room,
          scanned_at,
          result,
          method,
        })),
      });

      if (response.ok) {
        await markSent(response.received, new Date().toISOString());
        backoffMs = INTERVAL_MS;
        if (pending.length === BATCH_SIZE) nextDelay = 0;
      } else if (response.error === "invalid_pin") {
        paused = true;
        state = "pin";
        options.onPinRejected();
      } else {
        throw new Error(response.error);
      }
    }
  } catch (err) {
    state = navigator.onLine ? "retrying" : "offline";
    backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
    nextDelay = backoffMs;
  } finally {
    running = false;
    options.onStatus({ state, waiting: await countUnsent() });
    if (!paused) schedule(nextDelay);
  }
}
