/**
 * autofillEngine.js
 * Core autofill logic: text fields, file (resume) upload, textarea AI answers.
 *
 * Depends on: utils.js (AJA_Utils), fieldMapper.js (AJA_FieldMapper)
 */

(() => {
  const { nativeInputTrigger, highlightElement, sleep, rememberAnswer, recallAnswer, normalizeStr } = window.AJA_Utils;

  // ─── API Config ────────────────────────────────────────────────────────────

  const API_BASE = "http://localhost:3000"; // Change to your backend URL

  // ─── Profile Fetching ─────────────────────────────────────────────────────

  let _profileCache = null;

  /**
   * Fetch user profile from backend. Cached per page session.
   * @returns {Promise<Object>} profile data
   */
  async function fetchUserProfile() {
    if (_profileCache) return _profileCache;

    try {
      const res = await fetch(`${API_BASE}/api/user-profile`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });

      if (!res.ok) throw new Error(`Profile fetch failed: ${res.status}`);
      _profileCache = await res.json();
      return _profileCache;
    } catch (err) {
      console.warn("[AJA] Profile fetch failed, using stored profile:", err.message);

      // Fallback to chrome.storage cached profile
      const { userProfile } = await window.AJA_Utils.storageGet("userProfile");
      if (userProfile) {
        _profileCache = userProfile;
        return _profileCache;
      }

      throw new Error("No profile available. Please set up your profile in the extension popup.");
    }
  }

  // ─── Text Field Filling ───────────────────────────────────────────────────

  /**
   * Fill a single text input with the given value.
   * Handles React/Vue/Angular synthetic events.
   */
  async function fillTextField(element, value) {
    if (!element || value === undefined || value === null) return;

    element.focus();
    await sleep(50);
    nativeInputTrigger(element, value);
    highlightElement(element, "success");
    await sleep(30);
  }

  /**
   * Fill all detected text fields from the fieldMap using profile data.
   * @param {Object} fields - from fieldMapper.detectAndMapFields().fields
   * @param {Object} profile - user profile object
   * @returns {{ filled: string[], skipped: string[] }}
   */
  async function fillTextFields(fields, profile) {
    const filled = [];
    const skipped = [];

    // Build a resolved value map from profile
    const valueMap = {
      firstName:  profile.firstName || profile.name?.split(" ")[0] || "",
      lastName:   profile.lastName  || profile.name?.split(" ").slice(1).join(" ") || "",
      fullName:   profile.name || `${profile.firstName || ""} ${profile.lastName || ""}`.trim(),
      email:      profile.email    || "",
      phone:      profile.phone    || "",
      linkedin:   profile.linkedin || "",
      website:    profile.website  || profile.portfolio || "",
      location:   profile.location || "",
      salary:     profile.expectedSalary || "",
      experience: profile.yearsExperience ? String(profile.yearsExperience) : "",
    };

    for (const [fieldType, { element }] of Object.entries(fields)) {
      if (fieldType === "resume") continue; // handled separately
      if (element.tagName === "TEXTAREA") continue; // handled separately

      const value = valueMap[fieldType];
      if (!value) {
        skipped.push(fieldType);
        highlightElement(element, "error");
        continue;
      }

      await fillTextField(element, value);
      filled.push(fieldType);
    }

    return { filled, skipped };
  }

  // ─── Resume Upload ────────────────────────────────────────────────────────

  /**
   * Fetch the resume file from a URL and inject it into a file input.
   * Uses DataTransfer API — the only reliable cross-browser method.
   *
   * @param {HTMLInputElement} fileInput
   * @param {string} resumeUrl - URL to fetch the resume PDF/DOCX
   * @param {string} fileName  - desired file name
   */
  async function uploadResume(fileInput, resumeUrl, fileName = "resume.pdf") {
    if (!fileInput) throw new Error("No resume file input found");

    try {
      const response = await fetch(resumeUrl, { credentials: "include" });
      if (!response.ok) throw new Error(`Resume fetch failed: ${response.status}`);

      const blob = await response.blob();
      const file = new File([blob], fileName, { type: blob.type || "application/pdf" });

      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;

      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      fileInput.dispatchEvent(new Event("input",  { bubbles: true }));

      highlightElement(fileInput, "success");
      return true;
    } catch (err) {
      console.error("[AJA] Resume upload failed:", err);
      highlightElement(fileInput, "error");
      throw err;
    }
  }

  // ─── Textarea / Open-Ended Questions ─────────────────────────────────────

  /**
   * Classify a textarea question into a known answer category.
   * Returns one of: "why" | "strengths" | "coverLetter" | "experience" | "other"
   */
  function classifyQuestion(labelText) {
    const norm = normalizeStr(labelText);

    if (window.AJA_Utils.containsAny(norm, ["why do you want", "why are you interested", "why this role", "why join", "why us", "motivation"])) return "why";
    if (window.AJA_Utils.containsAny(norm, ["strength", "what makes you", "why should we hire"])) return "strengths";
    if (window.AJA_Utils.containsAny(norm, ["cover letter", "covering letter", "letter of interest"])) return "coverLetter";
    if (window.AJA_Utils.containsAny(norm, ["experience", "background", "tell us about yourself", "describe yourself"])) return "experience";

    return "other";
  }

  /**
   * Fill open-ended textareas using profile.answers + answer memory.
   *
   * @param {Array}  textareas - array of { element, label }
   * @param {Object} profile   - user profile with .answers
   * @returns {{ filled: number, skipped: number }}
   */
  async function fillTextareas(textareas, profile) {
    let filled = 0;
    let skipped = 0;

    for (const { element, label } of textareas) {
      if (!label) { skipped++; continue; }

      // 1. Check answer memory first (previously confirmed answer for this question)
      const memorized = await recallAnswer(label);
      if (memorized) {
        await fillTextField(element, memorized);
        filled++;
        continue;
      }

      // 2. Classify the question
      const category = classifyQuestion(label);
      const answers = profile.answers || {};

      let answer = null;
      if (category === "why")         answer = answers.why;
      if (category === "strengths")   answer = answers.strengths;
      if (category === "coverLetter") answer = answers.coverLetter;
      if (category === "experience")  answer = answers.experience;

      if (answer) {
        await fillTextField(element, answer);
        await rememberAnswer(label, answer); // store for future
        filled++;
      } else {
        // Highlight as needing manual input
        highlightElement(element, "error");
        skipped++;
      }
    }

    return { filled, skipped };
  }

  // ─── Submit Helpers ───────────────────────────────────────────────────────

  /**
   * Find and click a "Next" button (multi-step forms).
   * Returns true if a Next button was found and clicked.
   */
  async function clickNextButton(adapter) {
    const sel = adapter.nextSelector;
    if (!sel) return false;

    const btn = document.querySelector(sel);
    if (!btn) return false;

    btn.click();
    await sleep(800); // wait for next step to render
    return true;
  }

  /**
   * Highlight all unfilled required fields and return their count.
   */
  function auditRequiredFields(form) {
    const required = Array.from(
      form.querySelectorAll("input[required], textarea[required], select[required]")
    );
    let unfilled = 0;

    for (const el of required) {
      const empty = !el.value || el.value.trim() === "";
      if (empty) {
        highlightElement(el, "error");
        unfilled++;
      }
    }

    return unfilled;
  }

  // ─── Master Run ───────────────────────────────────────────────────────────

  /**
   * Main autofill entry point. Called from content.js or popup.js.
   *
   * @param {Object} detection  - output of AJA_FieldMapper.detectAndMapFields()
   * @returns {Object} result summary
   */
  async function runAutofill(detection) {
    if (!detection.detected) {
      return { success: false, reason: "No job application form detected." };
    }

    const profile = await fetchUserProfile();
    const { fields, textareas, adapter } = detection;

    // 1. Fill text/select fields
    const textResult = await fillTextFields(fields, profile);

    // 2. Upload resume
    let resumeUploaded = false;
    const resumeField = fields.resume;
    if (resumeField && profile.resumeUrl) {
      try {
        await uploadResume(resumeField.element, profile.resumeUrl, profile.resumeFileName || "resume.pdf");
        resumeUploaded = true;
      } catch (e) {
        console.warn("[AJA] Resume upload error:", e.message);
      }
    }

    // 3. Fill textareas
    const taResult = await fillTextareas(textareas, profile);

    // 4. Audit required fields
    const unfilledCount = auditRequiredFields(detection.form);

    return {
      success: true,
      platform: detection.platform,
      confidence: detection.confidence,
      textFieldsFilled: textResult.filled.length,
      textFieldsSkipped: textResult.skipped.length,
      resumeUploaded,
      textareasFilled: taResult.filled,
      textareasSkipped: taResult.skipped,
      unfilledRequired: unfilledCount,
      needsManualInput: unfilledCount > 0 || textResult.skipped.length > 0,
    };
  }

  // ─── Export ───────────────────────────────────────────────────────────────
  window.AJA_AutofillEngine = {
    runAutofill,
    fetchUserProfile,
    fillTextField,
    fillTextFields,
    uploadResume,
    fillTextareas,
    clickNextButton,
    auditRequiredFields,
    classifyQuestion,
  };
})();
