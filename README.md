# 🎯 AI Job Applier — Chrome Extension

A production-grade Chrome Extension (Manifest V3) that detects job application forms, intelligently maps fields, autofills your profile data, uploads your AI-optimized resume, and assists with submission — **always requiring your explicit confirmation before any application is submitted.**

---

## 📁 Folder Structure

```
extension/
├── manifest.json          # MV3 config — permissions, scripts, icons
├── background.js          # Service worker — badge, notifications, profile sync
├── content.js             # Page orchestrator — detection, messaging, overlay
├── fieldMapper.js         # Heuristic field detection & semantic mapping
├── autofillEngine.js      # Filling logic: text, file upload, textarea AI answers
├── popup.html             # Extension popup UI
├── popup.js               # Popup controller
├── styles.css             # Popup styles
├── utils.js               # Shared helpers: DOM, storage, answer memory
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

---

## 🚀 Setup Instructions

### Prerequisites
- Google Chrome 114+ (Manifest V3 required)
- Node.js backend running at `http://localhost:3000` (see Backend section)

### Installation

1. **Clone / download** this extension folder.

2. **Add icons** — Place PNG icons at `icons/icon16.png`, `icon32.png`, `icon48.png`, `icon128.png`.  
   You can generate them from any 128×128 icon using [squoosh.app](https://squoosh.app).

3. **Load the extension in Chrome:**
   - Open `chrome://extensions`
   - Enable **Developer Mode** (top right)
   - Click **Load unpacked**
   - Select the `extension/` folder

4. **Configure your backend URL:**
   - Click the extension icon → ⚙️ Settings
   - Set Backend URL to your API (default: `http://localhost:3000`)
   - Enter your profile details and save

5. **Set up the backend** (see below).

---

## 🔌 Backend API Requirements

Your backend must expose:

### `GET /api/user-profile`

Returns:
```json
{
  "name": "Alex Johnson",
  "firstName": "Alex",
  "lastName": "Johnson",
  "email": "alex@example.com",
  "phone": "+1 555 123 4567",
  "linkedin": "https://linkedin.com/in/alexjohnson",
  "website": "https://alexjohnson.design",
  "location": "San Francisco, CA",
  "yearsExperience": "5",
  "expectedSalary": "160000",
  "resumeUrl": "http://localhost:3000/api/resume/latest",
  "resumeFileName": "alex-johnson-resume.pdf",
  "answers": {
    "why": "I'm deeply excited about your mission because...",
    "strengths": "My greatest strength is my ability to...",
    "coverLetter": "Dear Hiring Manager, I am writing to express...",
    "experience": "Over the past 5 years, I have..."
  }
}
```

### `GET /api/resume/latest`

Returns the resume file as a binary download (PDF or DOCX).

---

## ✨ Features

| Feature | Details |
|---|---|
| **Form Detection** | Heuristic scoring on field count, keywords, file inputs. Activates on Greenhouse, Lever, Workday, and generic forms. |
| **Intelligent Field Mapping** | Scores each input against semantic field types using `name`, `id`, label text, placeholder, and aria attributes. Handles camelCase, snake_case, and natural language labels. |
| **Autofill Engine** | Fills text inputs + selects. Triggers React/Vue/Angular synthetic events (`input`, `change`, `blur`) so virtual DOMs register changes. |
| **Resume Upload** | Fetches resume from backend, converts to `File`, injects via `DataTransfer` API — the only cross-browser method for programmatic file input. |
| **Textarea AI Answers** | Classifies open-ended questions (why, strengths, cover letter) and fills from profile.answers. Unknown questions are flagged for manual input. |
| **Answer Memory** | Remembers confirmed answers per question text. On re-encounter, reuses previous answer automatically. |
| **Mandatory Confirmation** | A full-screen in-page overlay is shown before any submit. The Submit button is disabled if required fields are unfilled. |
| **Multi-Step Forms** | "Next Step" button detects and clicks the platform's Next button, then re-runs detection on the new step. |
| **Badge + Notifications** | Extension badge shows ON/OFF per tab. System notification fires once per domain when a high-confidence form is detected. |
| **Site Adapters** | Special handling for Greenhouse, Lever, and Workday with platform-specific selectors. |
| **Settings Panel** | In-popup settings to set backend URL and local profile fallback. |

---

## ⚠️ Limitations

- **File input restrictions**: Some sites (notably Workday) use custom file upload components that block `DataTransfer` injection. These require manual upload.
- **Shadow DOM**: Fields inside Web Components / Shadow DOM are not accessible to content scripts without additional `shadowRoot` traversal (not yet implemented).
- **CAPTCHA**: reCAPTCHA and hCaptcha challenges cannot be automated and require manual completion.
- **Login-gated forms**: If a site requires SSO or session authentication, the extension relies on your existing browser session.
- **Workday multi-step**: Workday's heavy React app may require multiple "Next Step" clicks and small delays for proper filling.
- **CORS on resume fetch**: The backend must include `Access-Control-Allow-Origin` headers for the extension's origin.

---

## 🔒 Security & Privacy

- **No auto-submission** — Every submission requires explicit user confirmation via an in-page overlay.
- **No fabricated data** — Only fills fields with real profile data. No fake skills, roles, or experience.
- **Local-first** — Profile data cached in `chrome.storage.local`, never sent to third parties.
- **Minimal permissions** — Only `activeTab`, `storage`, `scripting`, `notifications`. No `tabs` permission required.

---

## 🗺️ Future Roadmap

- [ ] **Shadow DOM traversal** — Support Workday's Web Component-based inputs
- [ ] **GPT/Claude live answer generation** — Generate custom answers per JD in real-time
- [ ] **Multi-file resume versioning** — Choose which optimized resume version to upload per job
- [ ] **Application tracker sync** — Push applied status back to the Job Hunter dashboard
- [ ] **Firefox support** — WebExtensions API compatibility pass
- [ ] **Site adapter marketplace** — Community-contributed adapters for ADP, iCIMS, Taleo, SmartRecruiters
- [ ] **Auto-detect next-page forms** — Follow redirect after submit to detect confirmation pages
- [ ] **Answer editor** — Edit saved answers directly from the popup

---

## 🛠️ Development

```bash
# Load unpacked (Chrome)
# chrome://extensions → Developer Mode → Load unpacked → select /extension

# Watch for file changes (no build step required — pure vanilla JS)
# Just reload the extension after editing:
# chrome://extensions → click Reload icon on "AI Job Applier"

# To debug content script:
# Open DevTools on any page → Console → filter by "AJA"

# To debug popup:
# Right-click extension icon → Inspect popup
```

---

## 📄 License

MIT — Part of the AI Job Hunter system.
