import { postJson } from "./api.js";
import { isCameraLive, loadDecoder, setDecodingPaused, startCamera, stopCamera } from "./camera.js";
import { hideResult, showResult, unlockAudio } from "./feedback.js";
import { allScans, addScan, countUnsent, getValue, setValue } from "./store.js";
import { startSync, syncNow } from "./sync.js";

const REPEAT_IGNORE_MS = 30 * 1000;
const ROSTER_REFRESH_MS = 10 * 60 * 1000;
const MAX_SEARCH_RESULTS = 30;
const DECODER_FAILED_MESSAGE = "The scanner failed to load. Check the connection and reload the page.";

const state = {
  deviceId: "",
  pin: "",
  volunteer: "",
  room: "",
  rooms: [],
  roster: new Map(),
  scanning: false,
  decoderFailed: false,
  waiting: 0,
  recentCodes: new Map(),
};

const $ = (id) => document.getElementById(id);

// ---- Startup ----

init();

async function init() {
  state.deviceId = (await getValue("device_id")) || (await createDeviceId());

  const settings = (await getValue("settings")) || {};
  state.pin = settings.pin || "";
  state.volunteer = settings.volunteer || "";
  state.room = settings.room || "";

  const rosterData = await getValue("roster_data");
  if (rosterData) applyRoster(rosterData);

  loadDecoder().catch(() => {
    state.decoderFailed = true;
    showCameraError(DECODER_FAILED_MESSAGE);
  });

  startSync({
    getCredentials: () => ({ pin: state.pin, deviceId: state.deviceId }),
    onStatus: renderSyncStatus,
    onPinRejected: showPinPrompt,
  });
  setInterval(refreshRoster, ROSTER_REFRESH_MS);
  bindEvents();

  if (!state.pin || !state.volunteer || !rosterData) {
    showScreen("setup");
  } else if (!roomById(state.room)) {
    showRoomScreen();
  } else {
    refreshRoster();
    showStartScreen();
  }
}

async function createDeviceId() {
  const deviceId = `d${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
  await setValue("device_id", deviceId);
  return deviceId;
}

function bindEvents() {
  $("setup-form").addEventListener("submit", onSetupSubmit);
  $("start-button").addEventListener("click", () => {
    unlockAudio();
    enterScanning();
  });
  $("start-change-room").addEventListener("click", showRoomScreen);
  $("camera-retry").addEventListener("click", enterScanning);
  $("result").addEventListener("click", hideResult);

  $("menu-button").addEventListener("click", () => openSheet("menu"));
  $("menu-close").addEventListener("click", closeSheets);
  $("menu-search").addEventListener("click", openSearch);
  $("menu-export").addEventListener("click", exportCsv);
  $("menu-change-room").addEventListener("click", () => {
    closeSheets();
    leaveScanning();
    showRoomScreen();
  });
  $("menu-sign-out").addEventListener("click", signOut);

  $("search-input").addEventListener("input", renderSearchResults);
  $("search-close").addEventListener("click", closeSheets);
  $("pin-form").addEventListener("submit", onPinSubmit);

  document.addEventListener("visibilitychange", onVisibilityChange);
}

// ---- Screens ----

function showScreen(name) {
  for (const screen of ["setup", "room", "start", "scan"]) {
    $(`screen-${screen}`).hidden = screen !== name;
  }
}

function showRoomScreen() {
  const container = $("room-buttons");
  container.replaceChildren(
    ...state.rooms.map((room) => {
      const button = document.createElement("button");
      button.textContent = room.name;
      const id = document.createElement("small");
      id.textContent = room.room_id;
      button.append(id);
      button.addEventListener("click", () => chooseRoom(room.room_id));
      return button;
    })
  );
  showScreen("room");
}

function showStartScreen() {
  $("start-room").textContent = roomLabel(state.room);
  $("start-volunteer").textContent = `Scanning as ${state.volunteer}`;
  showScreen("start");
}

async function chooseRoom(roomId) {
  state.room = roomId;
  await saveSettings();
  unlockAudio();
  enterScanning();
}

async function onSetupSubmit(event) {
  event.preventDefault();
  const volunteer = $("setup-name").value.trim();
  const pin = $("setup-pin").value;
  const button = event.submitter || $("setup-form").querySelector("button");
  const error = $("setup-error");

  error.textContent = "";
  button.disabled = true;
  button.textContent = "Checking…";
  try {
    const response = await postJson({ action: "roster", pin });
    if (!response.ok) {
      error.textContent = response.error === "invalid_pin" ? "Wrong PIN." : `Server error: ${response.error}`;
      return;
    }
    state.pin = pin;
    state.volunteer = volunteer;
    await storeRoster(response);
    await saveSettings();
    syncNow();
    showRoomScreen();
  } catch (err) {
    error.textContent = "Could not reach the server. Check the connection and try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Continue";
  }
}

async function signOut() {
  const waiting = await countUnsent();
  if (waiting > 0) {
    alert(`${waiting} scan(s) are still waiting to upload. Wait until everything is sent before signing out.`);
    return;
  }
  if (!confirm("Sign out of this scanner?")) return;
  closeSheets();
  leaveScanning();
  state.pin = "";
  state.volunteer = "";
  state.room = "";
  await saveSettings();
  $("setup-form").reset();
  showScreen("setup");
}

function saveSettings() {
  return setValue("settings", { pin: state.pin, volunteer: state.volunteer, room: state.room });
}

// ---- Roster ----

function applyRoster(data) {
  state.rooms = data.rooms;
  state.roster = new Map(data.roster.map((person) => [person.code.toUpperCase(), person]));
}

async function storeRoster(response) {
  const data = {
    rooms: response.rooms,
    sessions: response.sessions,
    roster: response.roster,
    fetched_at: new Date().toISOString(),
  };
  applyRoster(data);
  await setValue("roster_data", data);
}

async function refreshRoster() {
  if (!state.pin) return;
  try {
    const response = await postJson({ action: "roster", pin: state.pin });
    if (response.ok) {
      await storeRoster(response);
    } else if (response.error === "invalid_pin") {
      showPinPrompt();
    }
  } catch (err) {
    // Keep the stored roster; the next refresh will try again.
  }
}

function roomById(roomId) {
  return state.rooms.find((room) => room.room_id === roomId);
}

// A participant's room may be entered as either the room_id or the room name.
function findRoom(value) {
  const normalized = String(value).trim().toLowerCase();
  return state.rooms.find(
    (room) => room.room_id.toLowerCase() === normalized || room.name.toLowerCase() === normalized
  );
}

function roomLabel(value) {
  return findRoom(value)?.name || value;
}

// ---- Scanning ----

async function enterScanning() {
  showScreen("scan");
  $("scan-room").textContent = roomLabel(state.room);
  $("scan-volunteer").textContent = state.volunteer;
  if (state.decoderFailed) {
    showCameraError(DECODER_FAILED_MESSAGE);
    return;
  }
  $("camera-error").hidden = true;
  state.scanning = true;
  keepScreenAwake();
  try {
    await startCamera($("video"), onCode);
  } catch (err) {
    showCameraError(
      err.name === "NotAllowedError"
        ? "Camera access was blocked. Allow camera access for this site in the browser settings, then try again."
        : `The camera could not start (${err.name}).`
    );
  }
}

function leaveScanning() {
  state.scanning = false;
  stopCamera();
}

function showCameraError(message) {
  $("camera-error-text").textContent = message;
  $("camera-error").hidden = false;
}

function onCode(text) {
  const code = text.trim().toUpperCase();
  const now = Date.now();
  if (now - (state.recentCodes.get(code) || 0) < REPEAT_IGNORE_MS) return;
  state.recentCodes.set(code, now);
  recordScan(code, "qr");
}

async function recordScan(code, method) {
  const person = state.roster.get(code);
  let result = "unknown";
  if (person) {
    result = findRoom(person.room)?.room_id === state.room ? "ok" : "wrong_room";
  }

  try {
    await addScan(state.deviceId, {
      code,
      room: state.room,
      scanned_at: new Date().toISOString(),
      result,
      method,
      volunteer: state.volunteer,
    });
  } catch (err) {
    showResult("error", "Not saved", "This scan could not be stored on the phone. Scan again.");
    return;
  }

  if (result === "ok") {
    showResult("ok", person.first_name, `Team ${person.team_id}`);
  } else if (result === "wrong_room") {
    showResult("wrong_room", `Go to ${roomLabel(person.room)}`, `${person.first_name} · Team ${person.team_id}`);
  } else {
    showResult("unknown", "Unknown code", code);
  }

  renderSyncStatus({ state: "ok", waiting: await countUnsent() });
}

async function keepScreenAwake() {
  try {
    await navigator.wakeLock?.request("screen");
  } catch (err) {
    // Not supported or not allowed; the phone's auto-lock setting applies.
  }
}

function onVisibilityChange() {
  if (document.hidden || !state.scanning) return;
  keepScreenAwake();
  if (!isCameraLive()) enterScanning();
}

function renderSyncStatus({ state: syncState, waiting }) {
  state.waiting = waiting;
  const element = $("sync-status");
  element.classList.toggle("warn", waiting > 0 && syncState !== "ok");
  if (waiting === 0) {
    element.textContent = "✓ All sent";
  } else if (syncState === "offline") {
    element.textContent = `${waiting} waiting · offline`;
  } else if (syncState === "retrying") {
    element.textContent = `${waiting} waiting · retrying`;
  } else if (syncState === "pin") {
    element.textContent = `${waiting} waiting · PIN needed`;
  } else {
    element.textContent = `↑ ${waiting} waiting`;
  }
}

// ---- Sheets: menu, search, PIN prompt ----

function openSheet(id) {
  closeSheets();
  $(id).hidden = false;
  setDecodingPaused(true);
}

function closeSheets() {
  for (const id of ["menu", "search", "pin-prompt"]) $(id).hidden = true;
  setDecodingPaused(false);
}

function openSearch() {
  openSheet("search");
  $("search-input").value = "";
  renderSearchResults();
  $("search-input").focus();
}

function renderSearchResults() {
  const query = $("search-input").value.trim().toLowerCase();
  const list = $("search-results");
  if (!query) {
    list.replaceChildren();
    return;
  }
  const matches = [...state.roster.values()]
    .filter(
      (person) =>
        person.first_name.toLowerCase().includes(query) || person.team_id.toLowerCase().includes(query)
    )
    .slice(0, MAX_SEARCH_RESULTS);

  list.replaceChildren(
    ...matches.map((person) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.textContent = person.first_name;
      const detail = document.createElement("small");
      detail.textContent = ` · Team ${person.team_id} · ${roomLabel(person.room)}`;
      button.append(detail);
      button.addEventListener("click", () => {
        closeSheets();
        recordScan(person.code.toUpperCase(), "manual");
      });
      item.append(button);
      return item;
    })
  );
}

function showPinPrompt() {
  $("pin-input").value = "";
  $("pin-error").textContent = "";
  openSheet("pin-prompt");
}

async function onPinSubmit(event) {
  event.preventDefault();
  const pin = $("pin-input").value;
  try {
    const response = await postJson({ action: "roster", pin });
    if (!response.ok) {
      $("pin-error").textContent = response.error === "invalid_pin" ? "Wrong PIN." : `Server error: ${response.error}`;
      return;
    }
    state.pin = pin;
    await storeRoster(response);
    await saveSettings();
    closeSheets();
    syncNow();
  } catch (err) {
    $("pin-error").textContent = "Could not reach the server. Try again.";
  }
}

// ---- CSV export ----

async function exportCsv() {
  const columns = ["scan_id", "code", "room", "scanned_at", "result", "method", "volunteer", "sent", "sent_at"];
  const scans = await allScans();
  const escape = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const csv = [columns.join(","), ...scans.map((scan) => columns.map((column) => escape(scan[column])).join(","))].join(
    "\r\n"
  );

  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `scans-${state.deviceId}-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
  closeSheets();
}
