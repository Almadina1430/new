// Vercel serverless endpoint for SANAN EDU HUB's free-tier Gemini AI.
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
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!token) {
    return res.status(401).json({ error: "Please sign in before using AI features." });
  }
  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({ error: "The AI server is missing its Supabase configuration. Check the Vercel environment variables." });
  }
  if (!geminiKey) {
    return res.status(503).json({
      error: "Free AI is not connected yet. Add GEMINI_API_KEY from Google AI Studio to Vercel, then redeploy. Do not add a billing account."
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
    if (!messages.length || messages.length > 20) {
      return res.status(400).json({ error: "Provide 1 to 20 messages." });
    }

    const totalChars = messages.reduce((sum, message) => sum + String((message && message.content) || "").length, 0);
    if (totalChars > 30000) {
      return res.status(413).json({ error: "This AI request is too long. Please shorten the text and try again." });
    }

    const contents = messages.map(message => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: String(message.content || "").slice(0, 12000) }]
    }));

    // This endpoint is deliberately locked to a model with a published free tier.
    // There is no paid-model fallback or automatic billing upgrade.
    const wantsJson = messages.some(message => String((message && message.content) || "").includes("Return ONLY valid JSON"));

    const generationConfig = {
      temperature: 0.25,
      maxOutputTokens: 16384,
      thinkingConfig: { thinkingLevel: "MINIMAL" }
    };
    if (wantsJson) generationConfig.responseMimeType = "application/json";

    const aiRes = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": geminiKey
        },
        body: JSON.stringify({
          contents,
          generationConfig
        })
      }
    );

    const payload = await aiRes.json().catch(() => ({}));
    if (!aiRes.ok) {
      const detail = payload && payload.error && payload.error.message;
      const message = detail
        ? "Gemini free-tier error: " + String(detail).slice(0, 400)
        : "Gemini request failed (HTTP " + aiRes.status + ").";
      return res.status(aiRes.status === 429 ? 429 : 502).json({ error: message });
    }

    const candidate = (payload.candidates || [])[0] || {};
    if (candidate.finishReason === "MAX_TOKENS") {
      return res.status(502).json({ error: "The study set was too large for one AI response. Choose 10 or 15 items, or try again." });
    }
    const text = (candidate.content || {}).parts;
    const answer = Array.isArray(text)
      ? text.filter(part => typeof part.text === "string").map(part => part.text).join("\n")
      : "";

    if (!answer) {
      return res.status(502).json({ error: "Gemini returned no text. Try a shorter prompt or try again." });
    }
    return res.status(200).json({ text: answer });
  } catch (error) {
    console.error("SANAN free AI error", error);
    return res.status(500).json({ error: "AI request failed. Please try again." });
  }
}
