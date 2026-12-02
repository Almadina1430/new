// Vercel serverless endpoint for authenticated SANAN EDU HUB AI requests.
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!token) {
    return res.status(401).json({ error: "Please sign in before using AI features." });
  }
  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({ error: "The AI server is missing its Supabase configuration. Check the Vercel environment variables." });
  }
  if (!anthropicKey) {
    return res.status(503).json({ error: "AI is not configured yet. Add ANTHROPIC_API_KEY in Vercel Settings, Environment Variables, then redeploy the website." });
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
    if (!profiles.length || profiles[0].blocked) return res.status(403).json({ error: "This account cannot use AI features." });
    const messages = req.body && Array.isArray(req.body.messages) ? req.body.messages : [];
    if (!messages.length || messages.length > 20) return res.status(400).json({ error: "Provide 1 to 20 messages." });
    const totalChars = messages.reduce((sum, m) => sum + String((m && m.content) || "").length, 0);
    if (totalChars > 30000) return res.status(413).json({ error: "This AI request is too long. Please shorten the text and try again." });
    const safeMessages = messages.map(m => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(0, 12000)
    }));
    const aiRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": anthropicKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-haiku-5-5",
        max_tokens: 8000,
        messages: safeMessages
      })
    });
    const payload = await aiRes.json();
    if (!aiRes.ok) {
      const detail = payload && payload.error && payload.error.message;
      const message = detail
        ? "AI provider error: " + String(detail).slice(0, 400)
        : "AI provider request failed (HTTP " + aiRes.status + ").";
      return res.status(502).json({ error: message });
    }
    const text = (payload.content || []).filter(x => x.type === "text").map(x => x.text).join("\n");
    return res.status(200).json({ text });
  } catch (e) {
    console.error("SANAN AI error", e);
    return res.status(500).json({ error: "AI request failed." });
  }
}
