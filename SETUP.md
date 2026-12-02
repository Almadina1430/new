# SANAN EDU HUB – setup guide (do these in order, ~15 minutes)

## 1. Create the database (Supabase)
1. Supabase → **SQL Editor** → **New query**.
2. Open `supabase/setup.sql`, copy everything, paste, click **Run**. It is safe to run twice.
   It creates: member profiles, lectures, private member data, a PRIVATE `sanan-media` video bucket, and database/storage security rules. Uploaded videos require a signed-in member. Only admins can upload or delete them.

## 2. Tell Supabase about your website
Supabase → **Authentication → URL Configuration**
- **Site URL:** use the exact main address members will visit. If you use the Vercel address, set `https://new-omega-five-24.vercel.app`.
- **Redirect URLs:** add `https://new-omega-five-24.vercel.app/**`. If your custom domain is connected in Vercel, also add both `https://sananeduhub1430.com/**` and `https://www.sananeduhub1430.com/**`.
(This makes email-confirmation and password-reset links come back to your site.)

## 3. Add your publishable key
Already done – your publishable key is in `config.js`. (It is meant to be public. Never paste a *secret* / *service_role* key anywhere.)

## 4. Publish
1. In GitHub (`Almadina1430/new`, branch `main`) upload/replace all files from this ZIP.
2. You can delete `index (1).html` and `AudioStory.zip` – the site does not use them.
3. Vercel redeploys automatically. (Vercel settings: Framework Preset **Other**, no build command.)

## 5. Become the administrator (automatic)
Open your live site → **Sign in → Create account** with `hasnankhan5032@gmail.com`, click the confirmation link in the email, then sign in.
You are made admin automatically (you will see **ADMIN**, the green **Add Lecture Video** button and the **Admin panel**).
If you already had an account with that email, step 1 already promoted it – just sign in again.

## 6. AI study features (no AI provider key required)
The AI tutor, lecture flashcards, and quizzes now run in offline mode. They do not require a Gemini, Anthropic, or OpenAI API key, and no AI billing account is needed.

Keep these existing Supabase environment variables in Vercel so the server can verify member sign-ins:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` – the same public key used in `config.js`

No `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, or other AI provider key is needed. Vercel should redeploy automatically after the code changes.

Offline-mode limits:
- Flashcards and quizzes are extracted from the lecture transcript or notes supplied with the video.
- The site cannot watch a YouTube/MP4 video or transcribe its audio automatically in this mode.
- When no transcript or notes exist, it creates clearly labelled title-based review prompts instead of pretending they are fact-checked cards.
- The research panel creates an offline study brief. It does not perform live web searches or verify recent information.
- The tutor answers from supplied lecture notes and tells students when the notes do not contain an answer.

## What each person can do
| | Visitor | Member | Admin |
|---|---|---|---|
| Watch lectures, flashcards, quizzes | ✅ | ✅ | ✅ |
| Private notes, mastered cards, stats saved to account | – | ✅ | ✅ |
| AI tutor / generator | – | ✅ | ✅ |
| Add / upload / delete lectures | – | – | ✅ |
| Manage members (role, block) | – | – | ✅ |
These rules are enforced by Supabase itself, not just hidden buttons.

## Test checklist on the live site
- [ ] Logged out: lectures visible, no "Add" buttons, "Sign in" button shown
- [ ] Create a test member account → sign in works, no admin buttons
- [ ] Member writes a study note → refresh → note is still there; admin does NOT see it
- [ ] Admin: Add Lecture (YouTube link) → refresh / other browser → lecture is there
- [ ] Admin: Upload a small MP4 (≤ 50 MB) → plays after refresh
- [ ] Admin panel → delete a lecture → gone (and its video removed)
- [ ] Admin panel → Members → change a role / block a test member
- [ ] "Forgot password" email arrives and lets you set a new password

## Limits to know
- Free Supabase plan: **50 MB per video**. For longer lectures upload to YouTube (Unlisted) and paste the link.
- Blocking a member removes their admin rights and AI access; delete the account fully under Supabase → Authentication → Users.
- Until you add your first lecture, visitors see the 3 built-in sample lectures. Admin panel → "Import sample lectures" copies them into the database if you want them.

## What changed in the code
- `index.html` – same design; the app bundle moved to `app.js`, and 3 small scripts load first.
- `sanan-layer.js` – NEW: all Supabase logic (login, admin, sync, uploads, members).
- `config.js` – NEW: Supabase URL + publishable key.
- `app.js` – the original compiled app with 9 tiny patches (admin-only buttons, real video upload).
- `api/ai.js` – NEW: optional AI backend.
- `supabase/setup.sql` – NEW: database, storage, security rules.
- `vendor/supabase.js` – Supabase client library v2.119.0 (self-hosted, no CDN).

## 7. NotebookLM Use (Google Gemini Notebook)
The site now includes a **NotebookLM Use** section in the desktop and mobile navigation.

### Google connection setup
1. Create or select a Google Cloud project.
2. Enable the Gemini Notebook API (notebook.googleapis.com) in that project.
3. Configure the Google Auth Platform consent screen and add the scope https://www.googleapis.com/auth/notebook. The site also requests the basic userinfo.email scope so it can show which Google account is connected.
4. Create an OAuth 2.0 Web application client ID.
5. Add the website origins under Authorized JavaScript origins, including:
   - https://new-omega-five-24.vercel.app
   - Any custom domain currently used by the site, for example https://sananeduhub1430.com and https://www.sananeduhub1430.com
6. Copy only the OAuth Client ID into NOTEBOOKLM_CLIENT_ID in config.js. A client ID is public and may be used in browser code. Never place a client secret in config.js, GitHub, or browser code.
7. Publish or verify the OAuth consent configuration as Google requires before allowing all students to authorize the app. If the consent app remains in Testing mode, only configured test users can connect.

No Gemini API key, AI provider key, or billing-enabled Gemini API is used by this integration. Each student authorizes their own personal Google Account. Google currently limits this API preview to personal Google Accounts, and each person must open Google Notebook once before creating notebooks through the API.

### What the website can do
- Connect to a student's own Google Account using OAuth.
- List and create notebooks owned by that student.
- Add public website links and YouTube links to a selected notebook.
- Upload supported PDFs, documents, notes, images and audio files to a selected notebook.

### Important generation limitation
The current official Gemini Notebook API supports notebook and source management. It does not expose API methods to generate flashcards, quizzes, audio overviews, video overviews or study guides directly inside a third-party website. The website therefore opens the student's Google Notebook Studio for those generation steps. The student completes generation in Google's own interface, using the limits and features available to that Google Account. This integration does not claim to make Google generation unlimited or to bypass Google's account limits.

For current setup requirements and API capabilities, see:
- https://developers.google.com/notebook/docs
- https://developers.google.com/notebook/docs/authentication
- https://developers.google.com/notebook/docs/sources
