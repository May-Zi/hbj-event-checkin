// Continuous camera capture and QR decoding with zxing-wasm (served from this site).

import { prepareZXingModule, readBarcodes } from "./vendor/zxing-wasm/es/reader/index.js";

const WASM_URL = new URL("./vendor/zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;
const READER_OPTIONS = { formats: ["QRCode"], maxNumberOfSymbols: 1 };

const canvas = document.createElement("canvas");
const context = canvas.getContext("2d", { willReadFrequently: true });

let stream = null;
let video = null;
let onCode = null;
let decodingPaused = false;

export function loadDecoder() {
  return prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith(".wasm") ? WASM_URL : prefix + path) },
    fireImmediately: true,
  });
}

export async function startCamera(videoElement, codeHandler) {
  stopCamera();
  video = videoElement;
  onCode = codeHandler;
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: "environment" },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  });
  video.srcObject = stream;
  await video.play();
  decodeLoop(stream);
}

export function stopCamera() {
  if (!stream) return;
  stream.getTracks().forEach((track) => track.stop());
  stream = null;
  if (video) video.srcObject = null;
}

export function isCameraLive() {
  return Boolean(stream) && stream.getVideoTracks().some((track) => track.readyState === "live");
}

export function setDecodingPaused(value) {
  decodingPaused = value;
}

async function decodeLoop(activeStream) {
  while (stream === activeStream) {
    if (!decodingPaused && !document.hidden && video.readyState >= video.HAVE_CURRENT_DATA && video.videoWidth) {
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        const results = await readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), READER_OPTIONS);
        if (results.length > 0 && stream === activeStream) onCode(results[0].text);
      } catch (err) {
        console.error(err);
      }
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}
