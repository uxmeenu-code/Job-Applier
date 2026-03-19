/**
 * utils.js
 * Shared utility functions used across content.js, fieldMapper.js, autofillEngine.js
 * Injected first via manifest content_scripts ordering.
 */

// ─── String Helpers ─────────────────────────────────────────────────────────

/**
 * Normalize a string to lowercase, strip symbols, collapse whitespace.
 * Used for fuzzy field matching.
 */
function normalizeStr(str) {
  if (!str) return "";
  return str
    .toLowerCase()
    .replace(/[_\-./\\]/g, " ")   // convert common separators to spaces
    .replace(/([a-z])([A-Z])/g, "$1 $2") // split camelCase
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Check if a normalized string contains any of the given keywords.
 * @param {string} haystack - normalized field string
 * @param {string[]} needles  - array of keywords to match
 * @returns {boolean}
 */
function containsAny(haystack, needles) {
  return needles.some(needle => haystack.includes(needle));
}

// ─── DOM Helpers ─────────────────────────────────────────────────────────────

/**
 * Get the visible label text for an input element.
 * Checks: <label for>, aria-label, aria-labelledby, placeholder, title.
 */
function getLabelText(input) {
  // 1. <label for="inputId">
  if (input.id) {
    const label = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
    if (label) return label.innerText || label.textContent || "";
  }

  // 2. Wrapping <label>
  const parentLabel = input.closest("label");
  if (parentLabel) return parentLabel.innerText || parentLabel.textContent || "";

  // 3. aria-label attribute
  const ariaLabel = input.getAttribute("aria-label");
  if (ariaLabel) return ariaLabel;

  // 4. aria-labelledby
  const labelledBy = input.getAttribute("aria-labelledby");
  if (labelledBy) {
    const el = document.getElementById(labelledBy);
    if (el) return el.innerText || el.textContent || "";
  }

  // 5. Nearby preceding sibling or parent text (heuristic)
  const parent = input.parentElement;
  if (parent) {
    const prev = input.previousElementSibling;
    if (prev && ["LABEL", "SPAN", "DIV", "P"].includes(prev.tagName)) {
      return prev.innerText || prev.textContent || "";
    }
  }

  return "";
}

/**
 * Dispatch native events on an element so React/Vue/Angular
 * virtual DOM recognizes the value change.
 */
function nativeInputTrigger(element, value) {
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  )?.set;
  const nativeTextareaSetter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    "value"
  )?.set;

  if (element.tagName === "TEXTAREA" && nativeTextareaSetter) {
    nativeTextareaSetter.call(element, value);
  } else if (nativeInputValueSetter) {
    nativeInputValueSetter.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event("input",  { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  element.dispatchEvent(new Event("blur",   { bubbles: true }));
}

/**
 * Highlight an element briefly (green = filled, red = error).
 */
function highlightElement(el, type = "success") {
  const originalOutline = el.style.outline;
  const originalTransition = el.style.transition;
  el.style.transition = "outline 0.2s ease";
  el.style.outline = type === "success"
    ? "2px solid #22c55e"
    : "2px solid #ef4444";
  setTimeout(() => {
    el.style.outline = originalOutline;
    el.style.transition = originalTransition;
  }, 2000);
}

/**
 * Wait for a DOM element matching selector to appear (up to timeout ms).
 */
function waitForElement(selector, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(selector);
    if (existing) return resolve(existing);

    const observer = new MutationObserver(() => {
      const el = document.querySelector(selector);
      if (el) {
        observer.disconnect();
        resolve(el);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => {
      observer.disconnect();
      reject(new Error(`waitForElement: "${selector}" not found within ${timeout}ms`));
    }, timeout);
  });
}

/**
 * Sleep helper for async flows.
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── Storage Helpers ──────────────────────────────────────────────────────────

/**
 * Promisified chrome.storage.local.get
 */
function storageGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}

/**
 * Promisified chrome.storage.local.set
 */
function storageSet(data) {
  return new Promise(resolve => chrome.storage.local.set(data, resolve));
}

// ─── Answer Memory ────────────────────────────────────────────────────────────

/**
 * Persist a question→answer pair keyed by a normalized question hash.
 * On repeated encounters of the same question, reuse the stored answer.
 */
async function rememberAnswer(question, answer) {
  const { answerMemory = {} } = await storageGet("answerMemory");
  const key = normalizeStr(question).substring(0, 80);
  answerMemory[key] = answer;
  await storageSet({ answerMemory });
}

async function recallAnswer(question) {
  const { answerMemory = {} } = await storageGet("answerMemory");
  const key = normalizeStr(question).substring(0, 80);
  return answerMemory[key] || null;
}

// ─── Export (accessible as globals in content scripts) ───────────────────────
// Content scripts share the same scope per page, so we assign to window.
window.AJA_Utils = {
  normalizeStr,
  containsAny,
  getLabelText,
  nativeInputTrigger,
  highlightElement,
  waitForElement,
  sleep,
  storageGet,
  storageSet,
  rememberAnswer,
  recallAnswer,
};
