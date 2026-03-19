/**
 * fieldMapper.js
 * Intelligent job-application field detection and mapping.
 *
 * Strategy per field:
 *   1. Check input.name
 *   2. Check input.id
 *   3. Check associated label text  (via getLabelText helper)
 *   4. Check placeholder
 *   5. Check aria-label / aria-labelledby (handled inside getLabelText)
 *   6. Fuzzy / keyword matching on all gathered strings
 *
 * Returns a normalized FieldMap object keyed by semantic field name.
 */

(() => {
  const { normalizeStr, containsAny, getLabelText } = window.AJA_Utils;

  // ─── Keyword Dictionaries ──────────────────────────────────────────────────

  const FIELD_KEYWORDS = {
    firstName: ["first name", "firstname", "first", "given name", "given"],
    lastName:  ["last name", "lastname", "last", "surname", "family name"],
    fullName:  ["full name", "fullname", "name", "your name", "candidate name", "applicant name"],
    email:     ["email", "e-mail", "mail", "email address"],
    phone:     ["phone", "mobile", "cell", "telephone", "contact number", "phone number"],
    linkedin:  ["linkedin", "linked in", "linkedin url", "linkedin profile"],
    website:   ["website", "portfolio", "personal site", "url", "web"],
    location:  ["location", "city", "address", "where are you located", "current location"],
    resume:    ["resume", "cv", "curriculum vitae", "upload resume", "attach resume", "upload cv"],
    coverLetter: ["cover letter", "cover note", "covering letter", "letter of interest"],
    why:       ["why do you want", "why are you interested", "why this role", "why join", "motivation", "why us"],
    strengths: ["strengths", "what makes you", "why should we", "biggest strength"],
    experience: ["years of experience", "experience", "how many years"],
    salary:    ["salary", "compensation", "expected salary", "desired salary", "pay"],
  };

  // ─── Site-Specific Adapters ───────────────────────────────────────────────

  /**
   * Return form containers for known ATS platforms.
   * Falls back to generic detection.
   */
  function getSiteAdapter() {
    const url = window.location.href;

    if (url.includes("greenhouse.io") || url.includes("boards.greenhouse.io")) {
      return {
        platform: "greenhouse",
        formSelectors: ["#application_form", "form.application-form", "form"],
        resumeInputSelector: "input[id*='resume'], input[name*='resume']",
        submitSelector: "input[type='submit'], button[type='submit']",
        nextSelector: null,
      };
    }

    if (url.includes("lever.co") || url.includes("jobs.lever.co")) {
      return {
        platform: "lever",
        formSelectors: ["form.application-form", ".application-form", "form"],
        resumeInputSelector: "input[type='file']",
        submitSelector: "button[type='submit']",
        nextSelector: null,
      };
    }

    if (url.includes("workday.com") || url.includes("myworkdayjobs.com")) {
      return {
        platform: "workday",
        formSelectors: ["div[data-automation-id='formContainer']", "form"],
        resumeInputSelector: "input[type='file']",
        submitSelector: "button[data-automation-id='bottom-navigation-next-button'], button[type='submit']",
        nextSelector: "button[data-automation-id='bottom-navigation-next-button']",
      };
    }

    // Generic fallback
    return {
      platform: "generic",
      formSelectors: ["form"],
      resumeInputSelector: "input[type='file']",
      submitSelector: "button[type='submit'], input[type='submit']",
      nextSelector: "button[class*='next'], button[id*='next']",
    };
  }

  // ─── Field Scoring ────────────────────────────────────────────────────────

  /**
   * Score an input element against a semantic field type.
   * Returns a 0-100 confidence score.
   */
  function scoreField(input, fieldType) {
    const keywords = FIELD_KEYWORDS[fieldType];
    if (!keywords) return 0;

    const candidates = [
      normalizeStr(input.name || ""),
      normalizeStr(input.id || ""),
      normalizeStr(input.placeholder || ""),
      normalizeStr(getLabelText(input)),
    ];

    let score = 0;
    for (const candidate of candidates) {
      if (!candidate) continue;
      for (const kw of keywords) {
        if (candidate === kw) { score = Math.max(score, 100); break; }        // exact
        if (candidate.startsWith(kw) || candidate.endsWith(kw)) score = Math.max(score, 85);
        if (candidate.includes(kw)) score = Math.max(score, 70);
      }
    }
    return score;
  }

  // ─── Form Heuristic Detection ─────────────────────────────────────────────

  const JOB_FORM_KEYWORDS = [
    "resume", "cv", "apply", "application", "candidate",
    "linkedin", "cover letter", "position", "job",
  ];

  /**
   * Returns a confidence score 0-100 for how likely a form element is
   * a job application form.
   */
  function scoreForm(form) {
    const inputs = Array.from(form.querySelectorAll("input, textarea, select"));
    if (inputs.length < 2) return 0;

    let score = Math.min(inputs.length * 5, 30); // more fields → higher base score

    const allText = [
      form.innerText,
      form.innerHTML,
    ].join(" ").toLowerCase();

    for (const kw of JOB_FORM_KEYWORDS) {
      if (allText.includes(kw)) score += 10;
    }

    // File input strongly suggests resume upload
    if (form.querySelector("input[type='file']")) score += 20;

    return Math.min(score, 100);
  }

  // ─── Main: detectAndMapFields ─────────────────────────────────────────────

  /**
   * Scans the page for a job application form and maps its fields.
   *
   * @returns {{
   *   detected: boolean,
   *   platform: string,
   *   confidence: number,
   *   form: HTMLFormElement|null,
   *   fields: Object,
   *   textareas: Array,
   *   adapter: Object
   * }}
   */
  function detectAndMapFields() {
    const adapter = getSiteAdapter();
    let bestForm = null;
    let bestScore = 0;

    // Try each selector in order, pick highest-scoring form
    for (const selector of adapter.formSelectors) {
      const forms = Array.from(document.querySelectorAll(selector));
      for (const form of forms) {
        const s = scoreForm(form);
        if (s > bestScore) {
          bestScore = s;
          bestForm = form;
        }
      }
      if (bestForm && bestScore >= 40) break;
    }

    if (!bestForm || bestScore < 25) {
      return { detected: false, platform: adapter.platform, confidence: bestScore, form: null, fields: {}, textareas: [], adapter };
    }

    // ── Map individual fields ──────────────────────────────────────────────
    const allInputs = Array.from(
      bestForm.querySelectorAll("input:not([type='hidden']):not([type='submit']):not([type='button']), select, textarea")
    );

    const fields = {};
    const textareas = [];

    // For each semantic field, find best-scoring input
    const MAPPABLE_FIELDS = [
      "firstName", "lastName", "fullName",
      "email", "phone", "linkedin", "website",
      "location", "resume", "coverLetter",
      "why", "strengths", "experience", "salary",
    ];

    const assigned = new Set(); // prevent double-assigning same element

    for (const fieldType of MAPPABLE_FIELDS) {
      let best = null;
      let bestFieldScore = 0;

      for (const input of allInputs) {
        if (assigned.has(input)) continue;
        if (fieldType === "resume" && input.type !== "file") continue;
        if (fieldType !== "resume" && input.type === "file") continue;

        const s = scoreField(input, fieldType);
        if (s > bestFieldScore) {
          bestFieldScore = s;
          best = input;
        }
      }

      if (best && bestFieldScore >= 50) {
        fields[fieldType] = { element: best, confidence: bestFieldScore };
        assigned.add(best);
      }
    }

    // ── Collect textareas not already mapped ───────────────────────────────
    for (const input of allInputs) {
      if (input.tagName !== "TEXTAREA") continue;
      if (assigned.has(input)) continue;
      const label = getLabelText(input) || input.placeholder || "";
      textareas.push({ element: input, label });
    }

    return {
      detected: true,
      platform: adapter.platform,
      confidence: bestScore,
      form: bestForm,
      fields,
      textareas,
      adapter,
    };
  }

  // ─── Export ───────────────────────────────────────────────────────────────
  window.AJA_FieldMapper = {
    detectAndMapFields,
    getSiteAdapter,
    scoreForm,
    FIELD_KEYWORDS,
  };
})();
