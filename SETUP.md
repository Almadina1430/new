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

## 6. (Optional) Real AI for tutor / flashcards / quizzes
Without this the site still works and shows its built-in sample answers.
Vercel → Project → Settings → Environment Variables, add:
- `SUPABASE_PUBLISHABLE_KEY` – same publishable key as step 3
- `ANTHROPIC_API_KEY` – from console.anthropic.com (pay-as-you-go)
- `SUPABASE_URL` – already added ✓
Redeploy. Only signed-in, non-blocked members can use the AI, so strangers can't spend your credit.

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
