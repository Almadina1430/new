import { generateOfflineResponse } from "./offline-ai.js";

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!token) return res.status(401).json({ error: "Please sign in before using AI features." });
  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({
      error: "The server is missing its Supabase configuration. Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to Vercel. No AI provider key is required."
    });
  }

  try {
    const userRes = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: supabaseKey, Authorization: "Bearer " + token }
    });
    if (!userRes.ok) return res.status(401).json({ error: "Your session has expired. Sign in again." });

    const user = await userRes.json();
    const profileRes = await fetch(
      supabaseUrl + "/rest/v1/sanan_profiles?id=eq." + encodeURIComponent(user.id) + "&select=blocked",
      { headers: { apikey: supabaseKey, Authorization: "Bearer " + token } }
    );
    if (!profileRes.ok) return res.status(403).json({ error: "Unable to verify account permissions." });

    const profiles = await profileRes.json();
    if (!profiles.length || profiles[0].blocked) {
      return res.status(403).json({ error: "This account cannot use AI features." });
    }

    const messages = req.body && Array.isArray(req.body.messages) ? req.body.messages : [];
    if (!messages.length || messages.length > 20) return res.status(400).json({ error: "Provide 1 to 20 messages." });

    const totalChars = messages.reduce(
      (sum, message) => sum + String(message && message.content || "").length,
      0
    );
    if (totalChars > 30000) {
      return res.status(413).json({ error: "This request is too long. Shorten the lecture notes and try again." });
    }

    const safeMessages = messages.map(message => ({
      role: message && message.role === "assistant" ? "assistant" : "user",
      content: String(message && message.content || "").slice(0, 12000)
    }));
    return res.status(200).json({
      text: generateOfflineResponse(safeMessages),
      mode: "offline"
    });
  } catch (error) {
    console.error("SANAN offline study assistant error", error);
    return res.status(500).json({ error: "The offline study assistant could not complete this request. Please try again." });
  }
}
