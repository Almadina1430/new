// SANAN EDU HUB – public configuration.
// The publishable key is SAFE to put here: it is designed to be public.
// Real protection comes from the Row Level Security rules in supabase/setup.sql.
// NEVER put a "secret" / "service_role" key in this file.
window.SANAN_CONFIG = {
  SUPABASE_URL: "https://qlzczknaefopanyjhugk.supabase.co",
  SUPABASE_KEY: "sb_publishable_ZWnD7mZC4QyPgcRy0UbDhg_W4KG_pMe",
  MAX_UPLOAD_MB: 50, // Supabase free plan allows up to 50 MB per file
  NOTEBOOKLM_CLIENT_ID: "", // Public Google OAuth Web Client ID. Do not put a client secret here.
};
