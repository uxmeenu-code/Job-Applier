/**
 * content.js
 * Main content script. Runs on every page at document_idle.
 *
 * Responsibilities:
 *  1. Detect job application forms on load + DOM mutation
 *  2. Send detection state to popup (via chrome.runtime messaging)
 *  3. Handle autofill commands from popup
 *  4. Show in-page confirmation overlay before submit
 *  5. Handle multi-step form progression
 */

(() => {
  // Guard: only run once per page
  if (window.__AJA_CONTENT_INITIALIZED__) return;
  window.__AJA_CONTENT_INITIALIZED__ = true;

  const { sleep, waitForElement } = window.AJA_Utils;
  const { detectAndMapFields }     = window.AJA_FieldMapper;
  const { runAutofill, clickNextButton, auditRequiredFields } = window.AJA_AutofillEngine;

  // ─── State ─────────────────────────────────────────────────────────────────
  let _lastDetection = null;
  let _autofillResult = null;
  let _detectionInterval = null;

  // ─── Form Detection Loop ───────────────────────────────────────────────────

  /**
   * Run detection and notify background/popup of current state.
   */
  function runDetection() {
    const detection = detectAndMapFields();
    _lastDetection = detection;

    chrome.runtime.sendMessage({
      type: "DETECTION_UPDATE",
      payload: {
        detected:   detection.detected,
        platform:   detection.platform,
        confidence: detection.confidence,
        fieldCount: Object.keys(detection.fields).length,
        url:        window.location.href,
      },
    }).catch(() => {}); // popup may not be open; suppress error

    return detection;
  }

  // Initial detection
  runDetection();

  // Re-detect on DOM mutations (handles SPAs / dynamic forms)
  const mutationObserver = new MutationObserver(() => {
    clearTimeout(window.__AJA_MUTATION_DEBOUNCE__);
    window.__AJA_MUTATION_DEBOUNCE__ = setTimeout(() => {
      runDetection();
    }, 600);
  });
  mutationObserver.observe(document.body, { childList: true, subtree: true });

  // ─── In-Page Confirmation Overlay ─────────────────────────────────────────

  /**
   * Inject a full-screen overlay requesting user confirmation before submit.
   * Resolves true (confirm) or false (cancel).
   */
  function showConfirmationOverlay(summary) {
    return new Promise(resolve => {
      // Remove any existing overlay
      document.getElementById("aja-confirm-overlay")?.remove();

      const overlay = document.createElement("div");
      overlay.id = "aja-confirm-overlay";
      overlay.innerHTML = `
        <div class="aja-backdrop"></div>
        <div class="aja-modal" role="dialog" aria-modal="true" aria-labelledby="aja-modal-title">
          <div class="aja-modal-header">
            <span class="aja-icon">🎯</span>
            <h2 id="aja-modal-title">Confirm Application Submission</h2>
          </div>
          <div class="aja-modal-body">
            <p class="aja-summary-text">You're about to submit an application. Please review:</p>
            <ul class="aja-summary-list">
              <li><span class="aja-label">Platform</span><span class="aja-value">${escapeHtml(summary.platform)}</span></li>
              <li><span class="aja-label">Fields filled</span><span class="aja-value aja-green">${summary.textFieldsFilled}</span></li>
              ${summary.unfilledRequired > 0 ? `<li><span class="aja-label">⚠️ Unfilled required</span><span class="aja-value aja-red">${summary.unfilledRequired}</span></li>` : ""}
              <li><span class="aja-label">Resume uploaded</span><span class="aja-value ${summary.resumeUploaded ? "aja-green" : "aja-red"}">${summary.resumeUploaded ? "✓ Yes" : "✗ No"}</span></li>
            </ul>
            ${summary.needsManualInput ? `<p class="aja-warning">⚠️ Some fields need manual review before submitting.</p>` : ""}
          </div>
          <div class="aja-modal-footer">
            <button id="aja-cancel-btn" class="aja-btn aja-btn-cancel">Cancel</button>
            <button id="aja-confirm-btn" class="aja-btn aja-btn-confirm" ${summary.unfilledRequired > 0 ? "disabled" : ""}>
              Submit Application
            </button>
          </div>
        </div>
      `;

      // Inject styles
      injectOverlayStyles();

      document.body.appendChild(overlay);

      document.getElementById("aja-confirm-btn").addEventListener("click", () => {
        overlay.remove();
        resolve(true);
      });
      document.getElementById("aja-cancel-btn").addEventListener("click", () => {
        overlay.remove();
        resolve(false);
      });
      overlay.querySelector(".aja-backdrop").addEventListener("click", () => {
        overlay.remove();
        resolve(false);
      });
    });
  }

  function injectOverlayStyles() {
    if (document.getElementById("aja-overlay-styles")) return;
    const style = document.createElement("style");
    style.id = "aja-overlay-styles";
    style.textContent = `
      #aja-confirm-overlay { position: fixed; inset: 0; z-index: 2147483647; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
      .aja-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,0.65); backdrop-filter: blur(3px); }
      .aja-modal { position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%); background: #0f172a; border: 1px solid #1e3a5f; border-radius: 16px; width: 420px; max-width: calc(100vw - 40px); box-shadow: 0 25px 60px rgba(0,0,0,0.5); color: #e2e8f0; }
      .aja-modal-header { display: flex; align-items: center; gap: 10px; padding: 22px 24px 0; }
      .aja-icon { font-size: 22px; }
      .aja-modal-header h2 { margin: 0; font-size: 17px; font-weight: 700; color: #f1f5f9; }
      .aja-modal-body { padding: 18px 24px; }
      .aja-summary-text { font-size: 13px; color: #94a3b8; margin: 0 0 14px; }
      .aja-summary-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
      .aja-summary-list li { display: flex; justify-content: space-between; font-size: 13px; padding: 6px 12px; background: #1e293b; border-radius: 8px; }
      .aja-label { color: #64748b; }
      .aja-value { font-weight: 600; color: #94a3b8; }
      .aja-green { color: #4ade80 !important; }
      .aja-red   { color: #f87171 !important; }
      .aja-warning { margin: 14px 0 0; padding: 10px 12px; background: #451a03; border: 1px solid #78350f; border-radius: 8px; font-size: 12px; color: #fbbf24; }
      .aja-modal-footer { display: flex; gap: 10px; padding: 0 24px 22px; justify-content: flex-end; }
      .aja-btn { padding: 9px 20px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; border: none; transition: opacity 0.15s; }
      .aja-btn:disabled { opacity: 0.4; cursor: not-allowed; }
      .aja-btn-cancel  { background: #1e293b; color: #94a3b8; }
      .aja-btn-cancel:hover { background: #334155; }
      .aja-btn-confirm { background: linear-gradient(135deg, #3b82f6, #8b5cf6); color: #fff; }
      .aja-btn-confirm:hover:not(:disabled) { opacity: 0.9; }
    `;
    document.head.appendChild(style);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  // ─── Toast Notifications ───────────────────────────────────────────────────

  function showToast(message, type = "info", duration = 3500) {
    document.getElementById("aja-toast")?.remove();

    const toast = document.createElement("div");
    toast.id = "aja-toast";
    const colors = { info: "#3b82f6", success: "#22c55e", error: "#ef4444", warn: "#f59e0b" };
    toast.style.cssText = `
      position: fixed; bottom: 24px; right: 24px; z-index: 2147483646;
      background: #0f172a; border: 1px solid ${colors[type] || colors.info};
      color: #e2e8f0; padding: 12px 18px; border-radius: 10px;
      font-family: -apple-system, sans-serif; font-size: 13px; font-weight: 600;
      box-shadow: 0 8px 30px rgba(0,0,0,0.4); max-width: 320px;
      display: flex; align-items: center; gap: 8px;
      animation: aja-slide-in 0.25s ease;
    `;

    const icons = { info: "ℹ️", success: "✅", error: "❌", warn: "⚠️" };
    toast.textContent = `${icons[type] || ""} ${message}`;

    // Inject keyframe once
    if (!document.getElementById("aja-toast-style")) {
      const s = document.createElement("style");
      s.id = "aja-toast-style";
      s.textContent = `@keyframes aja-slide-in { from { opacity:0; transform:translateY(12px) } to { opacity:1; transform:translateY(0) } }`;
      document.head.appendChild(s);
    }

    document.body.appendChild(toast);
    setTimeout(() => toast?.remove(), duration);
  }

  // ─── Submit Handler ────────────────────────────────────────────────────────

  /**
   * Programmatically find and click the submit button.
   * Only called AFTER user confirmation.
   */
  function clickSubmit(adapter) {
    const btn = document.querySelector(adapter.submitSelector);
    if (btn) {
      btn.click();
      return true;
    }

    // Fallback: find submit by text
    const allBtns = Array.from(document.querySelectorAll("button, input[type='submit']"));
    const submitBtn = allBtns.find(b => {
      const t = (b.innerText || b.value || "").toLowerCase();
      return t.includes("submit") || t.includes("apply") || t.includes("send application");
    });

    if (submitBtn) {
      submitBtn.click();
      return true;
    }

    return false;
  }

  // ─── Message Router ────────────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const { type, payload } = message;

    switch (type) {

      // Popup requesting current detection state
      case "GET_DETECTION": {
        const det = runDetection();
        sendResponse({
          detected:   det.detected,
          platform:   det.platform,
          confidence: det.confidence,
          fieldCount: Object.keys(det.fields).length,
          url:        window.location.href,
        });
        break;
      }

      // Popup clicked "Auto Fill"
      case "RUN_AUTOFILL": {
        (async () => {
          try {
            showToast("Autofilling form…", "info");
            const detection = _lastDetection || detectAndMapFields();
            const result    = await runAutofill(detection);
            _autofillResult = result;

            if (result.needsManualInput) {
              showToast(`Filled ${result.textFieldsFilled} fields. ${result.unfilledRequired} required fields need manual input.`, "warn");
            } else {
              showToast(`Form filled successfully!`, "success");
            }
            sendResponse({ success: true, result });
          } catch (err) {
            showToast(err.message, "error");
            sendResponse({ success: false, error: err.message });
          }
        })();
        return true; // async response
      }

      // Popup clicked "Submit" — requires confirmation overlay
      case "REQUEST_SUBMIT": {
        (async () => {
          if (!_autofillResult) {
            sendResponse({ success: false, reason: "Please run Auto Fill first." });
            return;
          }

          const detection = _lastDetection;
          if (!detection?.detected) {
            sendResponse({ success: false, reason: "No form detected." });
            return;
          }

          // MANDATORY human confirmation
          const confirmed = await showConfirmationOverlay(_autofillResult);

          if (!confirmed) {
            showToast("Submission cancelled.", "info");
            sendResponse({ success: false, reason: "User cancelled." });
            return;
          }

          const submitted = clickSubmit(detection.adapter);
          if (submitted) {
            showToast("Application submitted! Good luck! 🎉", "success", 5000);
            sendResponse({ success: true });
          } else {
            showToast("Could not find submit button. Please submit manually.", "warn");
            sendResponse({ success: false, reason: "Submit button not found." });
          }
        })();
        return true;
      }

      // Popup wants a data preview
      case "GET_PREVIEW": {
        (async () => {
          try {
            const { AJA_AutofillEngine } = window;
            const profile = await AJA_AutofillEngine.fetchUserProfile();
            sendResponse({ success: true, profile });
          } catch (err) {
            sendResponse({ success: false, error: err.message });
          }
        })();
        return true;
      }

      // Popup triggered "Next Step"
      case "CLICK_NEXT": {
        (async () => {
          const detection = _lastDetection || detectAndMapFields();
          const advanced  = await clickNextButton(detection.adapter);
          if (advanced) {
            await sleep(1000);
            runDetection();
            showToast("Advanced to next step", "info");
          }
          sendResponse({ advanced });
        })();
        return true;
      }
    }
  });

  console.log("[AI Job Applier] Content script initialized on", window.location.hostname);
})();
