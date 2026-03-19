/**
 * popup.js
 * Controls the extension popup UI.
 * Communicates with content.js via chrome.tabs.sendMessage.
 */

// ─── DOM refs ──────────────────────────────────────────────────────────────────
const statusDot      = document.getElementById("status-dot");
const statusLabel    = document.getElementById("status-label");
const statusMeta     = document.getElementById("status-meta");
const statusCard     = document.getElementById("status-card");
const autofillBtn    = document.getElementById("autofill-btn");
const previewBtn     = document.getElementById("preview-btn");
const submitBtn      = document.getElementById("submit-btn");
const nextBtn        = document.getElementById("next-btn");
const previewPanel   = document.getElementById("preview-panel");
const previewContent = document.getElementById("preview-content");
const closePreviewBtn= document.getElementById("close-preview-btn");
const resultPanel    = document.getElementById("result-panel");
const resultRows     = document.getElementById("result-rows");
const settingsBtn    = document.getElementById("settings-btn");
const settingsPanel  = document.getElementById("settings-panel");
const closeSettingsBtn = document.getElementById("close-settings-btn");
const saveSettingsBtn  = document.getElementById("save-settings-btn");
const footerMsg      = document.getElementById("footer-msg");

// ─── State ─────────────────────────────────────────────────────────────────────
let activeTabId     = null;
let detection       = null;
let autofillDone    = false;

// ─── Init ──────────────────────────────────────────────────────────────────────
(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return setStatus("error", "No active tab.");
  activeTabId = tab.id;

  // Load saved settings into form
  loadSettingsIntoForm();

  // Ask content script for current detection state
  try {
    const resp = await sendToContent({ type: "GET_DETECTION" });
    if (resp) updateDetectionUI(resp);
    else       setStatus("idle", "Page scanning...");
  } catch (e) {
    setStatus("idle", "Extension not yet active on this page.");
  }
})();

// ─── Messaging ────────────────────────────────────────────────────────────────

function sendToContent(message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(activeTabId, message, response => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

// ─── UI State Helpers ─────────────────────────────────────────────────────────

function setStatus(state, label, meta = "") {
  statusDot.className = `status-dot status-${state}`;
  statusLabel.textContent = label;
  statusMeta.textContent  = meta;

  if (state === "detected") {
    statusCard.classList.add("status-card--active");
  } else {
    statusCard.classList.remove("status-card--active");
  }
}

function updateDetectionUI(det) {
  detection = det;

  if (det.detected) {
    setStatus(
      "detected",
      `Form detected — ${capitalise(det.platform)}`,
      `${det.fieldCount} fields mapped · ${det.confidence}% confidence`
    );
    autofillBtn.disabled = false;
    previewBtn.disabled  = false;

    // Show "Next Step" for multi-step platforms
    if (["workday"].includes(det.platform)) {
      nextBtn.style.display = "block";
    }
  } else {
    setStatus("idle", "No job form detected on this page.", det.url ? shortUrl(det.url) : "");
    autofillBtn.disabled = true;
    previewBtn.disabled  = true;
    submitBtn.disabled   = true;
  }
}

function showAutofillResult(result) {
  autofillDone = true;
  submitBtn.disabled = false;
  resultPanel.style.display = "block";

  const rows = [
    { label: "Fields filled",     value: result.textFieldsFilled, ok: result.textFieldsFilled > 0 },
    { label: "Fields skipped",    value: result.textFieldsSkipped, ok: result.textFieldsSkipped === 0 },
    { label: "Resume uploaded",   value: result.resumeUploaded ? "Yes" : "No", ok: result.resumeUploaded },
    { label: "Textareas filled",  value: result.textareasFilled, ok: true },
    { label: "Unfilled required", value: result.unfilledRequired, ok: result.unfilledRequired === 0 },
  ];

  resultRows.innerHTML = rows.map(r => `
    <div class="result-row">
      <span class="result-label">${r.label}</span>
      <span class="result-val ${r.ok ? "val-ok" : "val-warn"}">${r.value}</span>
    </div>
  `).join("");

  if (result.needsManualInput) {
    setFooter("⚠️ Some fields need manual input before submitting.", "warn");
  } else {
    setFooter("✓ All fields filled. Ready to submit.", "ok");
  }
}

function setFooter(msg, type = "default") {
  footerMsg.textContent = msg;
  footerMsg.className   = `footer-${type}`;
}

// ─── Button Handlers ──────────────────────────────────────────────────────────

autofillBtn.addEventListener("click", async () => {
  setButtonLoading(autofillBtn, true, "Filling…");
  try {
    const resp = await sendToContent({ type: "RUN_AUTOFILL" });
    if (resp?.success) {
      showAutofillResult(resp.result);
    } else {
      setFooter("Autofill failed: " + (resp?.error || "Unknown error"), "warn");
    }
  } catch (e) {
    setFooter("Error: " + e.message, "warn");
  } finally {
    setButtonLoading(autofillBtn, false, "Auto Fill");
  }
});

previewBtn.addEventListener("click", async () => {
  previewPanel.style.display = previewPanel.style.display === "none" ? "block" : "none";
  if (previewPanel.style.display === "none") return;

  previewContent.innerHTML = '<div class="loading-spinner">Loading profile…</div>';
  try {
    const resp = await sendToContent({ type: "GET_PREVIEW" });
    if (resp?.success && resp.profile) {
      renderProfilePreview(resp.profile);
    } else {
      previewContent.innerHTML = `<div class="error-msg">Could not load profile: ${resp?.error || "Unknown"}</div>`;
    }
  } catch (e) {
    previewContent.innerHTML = `<div class="error-msg">${e.message}</div>`;
  }
});

closePreviewBtn.addEventListener("click", () => {
  previewPanel.style.display = "none";
});

submitBtn.addEventListener("click", async () => {
  setButtonLoading(submitBtn, true, "Waiting…");
  try {
    const resp = await sendToContent({ type: "REQUEST_SUBMIT" });
    if (resp?.success) {
      setFooter("🎉 Application submitted!", "ok");
      submitBtn.disabled = true;
    } else {
      setFooter(resp?.reason || "Submission failed.", "warn");
    }
  } catch (e) {
    setFooter("Error: " + e.message, "warn");
  } finally {
    setButtonLoading(submitBtn, false, "Submit Application");
  }
});

nextBtn.addEventListener("click", async () => {
  setButtonLoading(nextBtn, true, "Advancing…");
  try {
    const resp = await sendToContent({ type: "CLICK_NEXT" });
    if (resp?.advanced) {
      autofillDone = false;
      submitBtn.disabled = true;
      resultPanel.style.display = "none";
      // Re-query detection after step advance
      setTimeout(async () => {
        const det = await sendToContent({ type: "GET_DETECTION" });
        if (det) updateDetectionUI(det);
      }, 1200);
    }
  } finally {
    setButtonLoading(nextBtn, false, "→ Next Step");
  }
});

// ─── Settings Panel ───────────────────────────────────────────────────────────

settingsBtn.addEventListener("click", () => {
  settingsPanel.style.display = settingsPanel.style.display === "none" ? "block" : "none";
});
closeSettingsBtn.addEventListener("click", () => {
  settingsPanel.style.display = "none";
});

saveSettingsBtn.addEventListener("click", async () => {
  const apiUrl   = document.getElementById("api-url-input").value.trim();
  const name     = document.getElementById("profile-name-input").value.trim();
  const email    = document.getElementById("profile-email-input").value.trim();
  const phone    = document.getElementById("profile-phone-input").value.trim();
  const linkedin = document.getElementById("profile-linkedin-input").value.trim();

  const localProfile = { name, email, phone, linkedin };
  await chrome.storage.local.set({ apiUrl, userProfile: { ...localProfile } });

  settingsPanel.style.display = "none";
  setFooter("Settings saved.", "ok");
});

async function loadSettingsIntoForm() {
  const data = await chrome.storage.local.get(["apiUrl", "userProfile"]);
  if (data.apiUrl) document.getElementById("api-url-input").value = data.apiUrl;
  if (data.userProfile) {
    const p = data.userProfile;
    document.getElementById("profile-name-input").value    = p.name    || "";
    document.getElementById("profile-email-input").value   = p.email   || "";
    document.getElementById("profile-phone-input").value   = p.phone   || "";
    document.getElementById("profile-linkedin-input").value= p.linkedin|| "";
  }
}

// ─── Profile Preview Renderer ─────────────────────────────────────────────────

function renderProfilePreview(profile) {
  const fields = [
    ["Name",     profile.name || profile.firstName],
    ["Email",    profile.email],
    ["Phone",    profile.phone],
    ["LinkedIn", profile.linkedin],
    ["Resume",   profile.resumeUrl ? "Attached ✓" : "Not set"],
  ].filter(([, v]) => v);

  previewContent.innerHTML = fields.map(([k, v]) => `
    <div class="preview-row">
      <span class="preview-key">${k}</span>
      <span class="preview-val">${escapeHtml(String(v))}</span>
    </div>
  `).join("") || "<p class='error-msg'>No profile data available.</p>";
}

// ─── Misc Helpers ─────────────────────────────────────────────────────────────

function setButtonLoading(btn, loading, label) {
  btn.disabled = loading;
  if (loading) {
    btn.dataset.originalText = btn.innerHTML;
    btn.innerHTML = `<span class="spinner"></span> ${label}`;
  } else {
    btn.innerHTML = btn.dataset.originalText || label;
  }
}

function capitalise(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}

function shortUrl(url) {
  try { return new URL(url).hostname; } catch { return url; }
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
}
