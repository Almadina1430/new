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
- [ ] Admin: Add Lecture (YouTube link) → choose 1, 2, or 3 study items → refresh / other browser → lecture and requested study set are there
- [ ] Quick Cards: paste notes, generate 1 card, then repeat with 2 and 3 cards. Confirm the exact number appears and Reveal answer works.
- [ ] Admin: Upload a small MP4 (≤ 50 MB) → plays after refresh
- [ ] Admin panel → delete a lecture → gone (and its video removed)
- [ ] Admin panel → Members → change a role / block a test member
- [ ] "Forgot password" email arrives and lets you set a new password

## Limits to know
- Free Supabase plan: **50 MB per video**. For longer lectures upload to YouTube (Unlisted) and paste the link.
- Blocking a member removes their admin rights and AI access; delete the account fully under Supabase → Authentication → Users.
- Until you add your first lecture, visitors see the 3 built-in sample lectures. Admin panel → "Import sample lectures" copies them into the database if you want them.

## What changed in the code
- `index.html` – loads the app, Supabase client, account layer, resources, archives, and Quick Cards.
- `sanan-layer.js` – Supabase login, admin controls, lecture sync, private progress, and secure uploads.
- `config.js` – public Supabase URL and publishable key.
- `app.js` – the compiled learning app, including the built-in AI Flashcards and quiz tabs.
- `notebooklm-studio.js` – the separate in-site Quick Cards tool for creating 1, 2, or 3 cards from supplied notes.
- `api/ai.js` and `api/offline-ai.js` – authenticated offline study generation. No AI provider key is required.
- `supabase/setup.sql` – database, storage, and row-level security policies.
- Supabase JS loads from jsDelivr with an unpkg fallback. The site no longer requests a missing local `vendor/supabase.js` file.

## 7. In-site flashcards

The **Quick Cards** item beside the built-in **AI Flashcards** tab opens a separate notes-based study tool inside SANAN EDU HUB. It does not redirect students to another website.

- Students can select a lecture already saved on the website, paste notes or a transcript, or load a .txt / .md / .csv text file.
- Students choose to create 1, 2, or 3 flashcards.
- The lecture upload form also offers 1, 2, or 3 study items. Its default is 3, matching the offline generator limit.
- The free generator extracts study points from the supplied notes. It does not need a Gemini, NotebookLM, OpenAI, or Anthropic API key.
- The generator needs actual notes or a transcript. It cannot watch a video or transcribe its audio automatically.
- PDF and direct YouTube processing are not included in this flashcard-only tool.
- Students must sign in to use the generator. The existing Supabase account checks remain in place.
