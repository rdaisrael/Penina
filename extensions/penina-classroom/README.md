# Penina Classroom Grade Breakdown (Chrome)

Displays **Base: 10/12 · Extra: +3** below the existing Classroom grade. It never writes a Classroom grade, changes a title, submits work, or sends email. Classroom remains the source of the official numeric grade.

## Installation

The accompanying Penina server changes must be deployed separately before real score loading works. This repository change does not deploy them.

1. In Chrome, open `chrome://extensions` and turn on Developer mode.
2. Choose **Load unpacked** and select this `extensions/penina-classroom` folder (the folder containing `manifest.json`). If using the ZIP, extract it first.
3. Reload existing Classroom and Penina tabs so the extension can connect.
4. Sign in to Penina teacher tools and Classroom using the same Google teacher account. Keep a Penina tab open.
5. Open the class **People** page. In the Penina panel, click **Link student emails**. The extension opens each student's options menu to read the email label; it does not click Email or send anything.
6. Open **Grades** and click **Load / refresh breakdown**.

Repeat student linking after restarting Chrome, after one hour, or after roster/account changes. Refresh scores after saving corrections or changing grades. Scores disappear after five minutes until refreshed. If additional assignment columns load later, refresh again. The popup can open Penina or clear all extension-held student links and scores.

School-managed Chrome may require administrator approval for unpacked extensions. This is a local install, not a Chrome Web Store publication. Future browser support is not included.

## Matching and limits

- Uses existing encoded course/assignment/student identifiers in Classroom links; no extra codes or name matching.
- People-page student IDs are bridged to Penina via the exact school email in the student menu. The signed-in teacher email must match Penina.
- Only Penina-linked assignments and submitted student records can display breakdowns. Imported WL #2 and both introductory retakes use their established grading reports; custom quizzes use the quiz-builder report. Ungraded quizzes have no score annotation.
- Duplicate assignments, ambiguous identities, and multiple attempts are not guessed. Multiple attempts display a review notice. Pending correction is marked explicitly.
- If Classroom's numeric grade or denominator differs from Penina, the extension shows a mismatch notice. Missing/unrecognized Classroom grade text is marked unverified. An unsent Penina correction can still supply a breakdown if its total equals Classroom's grade; this does not certify that the correction was sent.
- The interface adapter currently recognizes the English Classroom labels inspected during development. Unrecognized/localized layouts fail closed; they are not silently matched by names.
- The extension updates annotations after row sorting, navigation, and DOM replacement. Classroom layout changes may require maintenance.
- Only installed Chrome browsers display annotations. Classroom mobile, exports, and other teachers' browsers are unchanged.

## Data and authorization

Chrome permissions are limited to Classroom, the canonical Penina website, and extension storage. No cookie-reading, browsing-history, Gmail, or additional Google OAuth permissions. It uses the existing Penina sign-in through a fixed, same-origin content-script bridge. No authentication tokens are copied into the extension.

Student email links are stored in `chrome.storage.session` (memory, not sync or disk storage), scoped to teacher and course. Scores stay in the Classroom content script's memory. Clearing extension data removes both. No telemetry or third-party server is used.

The new Penina endpoints verify the registered teacher, current Classroom teacher membership, and saved assignment ownership. Existing report handlers enforce quiz access and grading rules. Responses include only student emails, score totals/breakdown, and grading status, never answers, model answers, recordings, or feedback. No assignment/grade write is performed by either endpoint.

## Local verification

From the repository root:

```sh
node --test tests/quiz-extension.test.js tests/quiz-account.test.js tests/quiz-builder.test.js tests/quiz-submissions.test.js tests/quiz-correction-email.test.js tests/asset-versioning.test.js
PLAYWRIGHT_BROWSERS_PATH=/private/tmp/penina-playwright node tests/quiz-extension.browser.cjs
```

The browser test loads the actual Manifest V3 extension in an isolated Chromium profile. Every website request is intercepted with local fixtures. It checks the worker, authenticated-page bridge, email linking, duplicate names, scores, reordering, mismatches, duplicate columns and authentication failure. This is not a claim that the undeployed endpoints have been tested on the live site.
