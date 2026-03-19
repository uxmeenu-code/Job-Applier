/**
 * background.js — Service Worker (Manifest V3)
 *
 * Responsibilities:
 *  1. Listen for detection updates from content scripts
 *  2. Update extension badge to show detection state
 *  3. Show system notifications for high-confidence detections
 *  4. Manage periodic profile sync from backend
 *  5. Route cross-tab messaging
 */

const API_BASE = "http://localhost:3000";

// ─── Badge Management ─────────────────────────────────────────────────────────

function setBadge(tabId, detected, platform) {
  chrome.action.setBadgeText({
    tabId,
    text: detected ? "ON" : "",
  });
  chrome.action.setBadgeBackgroundColor({
    tabId,
    color: detected ? "#3b82f6" : "#64748b",
  });
  chrome.action.setTitle({
    tabId,
    title: detected
      ? `AI Job Applier — Form detected (${platform})`
      : "AI Job Applier — No form detected",
  });
}

// ─── Detection Update Handler ─────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender?.tab?.id;

  if (message.type === "DETECTION_UPDATE") {
    const { detected, platform, confidence, url } = message.payload;

    if (tabId) setBadge(tabId, detected, platform || "generic");

    // Notify once per domain when a new form is detected (high confidence)
    if (detected && confidence >= 50) {
      notifyDetection(tabId, platform, url, confidence);
    }
  }
});

// ─── Notification (once per domain) ──────────────────────────────────────────

const _notifiedDomains = new Set();

function notifyDetection(tabId, platform, url, confidence) {
  try {
    const domain = new URL(url).hostname;
    if (_notifiedDomains.has(domain)) return;
    _notifiedDomains.add(domain);

    chrome.notifications.create(`aja-detect-${Date.now()}`, {
      type:     "basic",
      iconUrl:  "icons/icon48.png",
      title:    "Job Form Detected!",
      message:  `${platform} application form on ${domain} (${confidence}% confidence). Click to autofill.`,
      priority: 1,
      buttons:  [{ title: "Auto Fill Now" }],
    });
  } catch (_) {
    // URL parsing can fail; ignore
  }
}

// Handle notification button click → send autofill command to content script
chrome.notifications.onButtonClicked.addListener((notifId, btnIdx) => {
  if (btnIdx === 0) {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (tab?.id) {
        chrome.tabs.sendMessage(tab.id, { type: "RUN_AUTOFILL" });
      }
    });
  }
});

// ─── Profile Sync ─────────────────────────────────────────────────────────────

/**
 * Fetch and cache the user profile from the backend.
 * Called on install and every 30 minutes.
 */
async function syncProfile() {
  try {
    const res = await fetch(`${API_BASE}/api/user-profile`);
    if (!res.ok) return;
    const profile = await res.json();
    await chrome.storage.local.set({ userProfile: profile, profileSyncedAt: Date.now() });
    console.log("[AJA Background] Profile synced.");
  } catch (e) {
    console.warn("[AJA Background] Profile sync failed:", e.message);
  }
}

// Sync on install
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install" || reason === "update") {
    syncProfile();
    chrome.storage.local.set({ answerMemory: {}, installDate: Date.now() });
  }
});

// Periodic sync via chrome.alarms
chrome.alarms.create("profile-sync", { periodInMinutes: 30 });
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === "profile-sync") syncProfile();
});

console.log("[AJA] Background service worker started.");
