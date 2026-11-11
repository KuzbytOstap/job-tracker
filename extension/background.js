import { registerOrchestrator } from "./autofill/orchestrator.js";

const ICON_COLOR = "#d4642a";

function drawIcon(size) {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d");

  context.fillStyle = ICON_COLOR;
  context.beginPath();
  context.roundRect(0, 0, size, size, size * 0.28);
  context.fill();

  context.fillStyle = "#ffffff";
  context.font = `700 ${Math.round(size * 0.62)}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("J", size / 2, size / 2 + size * 0.04);

  return context.getImageData(0, 0, size, size);
}

function setToolbarIcon() {
  try {
    chrome.action.setIcon({
      imageData: {
        16: drawIcon(16),
        32: drawIcon(32),
        48: drawIcon(48),
        128: drawIcon(128),
      },
    });
  } catch {
    return;
  }
}

function openPanelOnActionClick() {
  try {
    Promise.resolve(chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })).catch(() => undefined);
  } catch {
    return;
  }
}

chrome.runtime.onInstalled.addListener(setToolbarIcon);
chrome.runtime.onStartup.addListener(setToolbarIcon);
openPanelOnActionClick();
registerOrchestrator();
