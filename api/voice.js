import { setTimeout as delay } from "node:timers/promises";

export const config = { maxDuration: 60 };

const BUCKET = "sanan-media";
const SAMPLE_PATH = "sanan-voice/reference.mp3";
const CONFIG_PATH = "sanan-voice/voice-config.json";
const FISH_BASE = "https://api.fish.audio";

function reply(res, status, payload) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json(payload);
}

function getBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch (_) {}
  }
  return {};
}

function cleanError(value, fallback) {
  if (!value) return fallback;
  if (typeof value === "string") return value.slice(0, 500);
  if (value.message) return String(value.message).slice(0, 500);
  if (value.detail) return String(value.detail).slice(0, 500);
  return fallback;
}

async function authenticate(req, requireAdmin) {
  const authorization = req.headers.authorization || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const supabaseUrl = process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    req.headers["x-supabase-url"] ||
    "";
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    req.headers.apikey ||
    req.headers["x-supabase-key"] ||
    "";

  if (!token) throw Object.assign(new Error("Please sign in to SANAN EDU HUB first."), { status: 401 });
  if (!supabaseUrl || !supabaseKey) {
    throw Object.assign(new Error("The voice service is missing its Supabase configuration."), { status: 503 });
  }

  const headers = { apikey: supabaseKey, Authorization: "Bearer " + token };
  const userResponse = await fetch(supabaseUrl + "/auth/v1/user", { headers });
  if (!userResponse.ok) throw Object.assign(new Error("Your session has expired. Sign in again."), { status: 401 });
  const user = await userResponse.json();

  const profileUrl = supabaseUrl + "/rest/v1/sanan_profiles?id=eq." +
    encodeURIComponent(user.id) + "&select=role,blocked";
  const profileResponse = await fetch(profileUrl, { headers });
  if (!profileResponse.ok) throw Object.assign(new Error("Unable to verify your SANAN EDU HUB account."), { status: 403 });
  const profiles = await profileResponse.json();
  const profile = profiles && profiles[0];

  if (!profile || profile.blocked) {
    throw Object.assign(new Error("This account cannot use the voice feature."), { status: 403 });
  }
  if (requireAdmin && profile.role !== "admin") {
    throw Object.assign(new Error("Only the SANAN EDU HUB administrator can set up the founder voice."), { status: 403 });
  }

  return { token, supabaseUrl, supabaseKey, headers, user, profile };
}

async function storageRequest(auth, path, options) {
  const url = auth.supabaseUrl + "/storage/v1/object/" + path;
  return fetch(url, {
    ...options,
    headers: {
      apikey: auth.supabaseKey,
      Authorization: "Bearer " + auth.token,
      ...(options && options.headers ? options.headers : {})
    }
  });
}

async function readVoiceConfig(auth) {
  const response = await storageRequest(
    auth,
    "authenticated/" + BUCKET + "/" + CONFIG_PATH,
    { method: "GET" }
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    const detail = await response.text();
    if (response.status === 400 && /not found|object not found|no such object/i.test(detail)) return null;
    throw Object.assign(new Error(cleanError(detail, "Could not read the private voice configuration.")), { status: 502 });
  }
  return response.json();
}

async function saveVoiceConfig(auth, value) {
  const response = await storageRequest(
    auth,
    BUCKET + "/" + CONFIG_PATH,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-upsert": "true" },
      body: JSON.stringify(value)
    }
  );
  if (!response.ok) {
    const detail = await response.text();
    throw Object.assign(new Error(cleanError(detail, "Could not save the private voice configuration.")), { status: 502 });
  }
}

async function deleteVoiceSample(auth) {
  try {
    const response = await storageRequest(
      auth,
      BUCKET,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefixes: [SAMPLE_PATH] })
      }
    );
    if (!response.ok) {
      const detail = await response.text();
      console.warn("[SANAN voice] Could not remove the temporary sample:", cleanError(detail, "storage delete failed"));
    }
  } catch (error) {
    console.warn("[SANAN voice] Could not remove the temporary sample:", error && error.message ? error.message : error);
  }
}

async function fishModelStatus(modelId) {
  const key = process.env.FISH_API_KEY;
  const response = await fetch(FISH_BASE + "/model/" + encodeURIComponent(modelId), {
    headers: { Authorization: "Bearer " + key }
  });
  if (!response.ok) {
    const detail = await response.text();
    throw Object.assign(new Error(cleanError(detail, "Fish Audio could not check the voice model.")), { status: 502 });
  }
  return response.json();
}

async function cloneVoice(auth) {
  const fishKey = process.env.FISH_API_KEY;
  if (!fishKey) {
    throw Object.assign(new Error("Add FISH_API_KEY to the SANAN EDU HUB Vercel project environment variables, then redeploy. The key stays on the server and is never exposed to students."), { status: 503 });
  }

  const sampleResponse = await storageRequest(
    auth,
    "authenticated/" + BUCKET + "/" + SAMPLE_PATH,
    { method: "GET" }
  );
  if (!sampleResponse.ok) {
    const detail = await sampleResponse.text();
    throw Object.assign(new Error(cleanError(detail, "Upload the supplied voice sample from the Voice Setup page first.")), { status: 400 });
  }

  const sampleBytes = await sampleResponse.arrayBuffer();
  if (!sampleBytes.byteLength) {
    throw Object.assign(new Error("The uploaded voice sample is empty. Please upload the provided MP3 again."), { status: 400 });
  }

  const form = new FormData();
  form.set("type", "tts");
  form.set("title", "Sanan Nasir, SANAN EDU HUB");
  form.set("train_mode", "fast");
  form.set("visibility", "private");
  form.set("voices", new Blob([sampleBytes], { type: "audio/mpeg" }), "Sanan-voice-sample.mp3");

  const createResponse = await fetch(FISH_BASE + "/model", {
    method: "POST",
    headers: { Authorization: "Bearer " + fishKey },
    body: form
  });
  if (!createResponse.ok) {
    const detail = await createResponse.text();
    throw Object.assign(new Error(cleanError(detail, "Fish Audio could not create the private voice model.")), { status: createResponse.status === 401 ? 503 : 502 });
  }

  const created = await createResponse.json();
  const modelId = created && created._id;
  if (!modelId) {
    throw Object.assign(new Error("Fish Audio did not return a voice model ID."), { status: 502 });
  }

  let state = created.state || "created";
  const saved = {
    provider: "fish-audio",
    modelId,
    state,
    model: "s3-pro-free",
    updatedAt: new Date().toISOString()
  };
  await saveVoiceConfig(auth, saved);
  // The clone is stored privately by Fish Audio. Remove the original media sample
  // from the shared lecture bucket once the model has been safely recorded.
  await deleteVoiceSample(auth);

  for (let attempt = 0; attempt < 10 && state !== "trained" && state !== "failed"; attempt++) {
    await delay(2000);
    const latest = await fishModelStatus(modelId);
    state = latest.state || state;
    saved.state = state;
    saved.updatedAt = new Date().toISOString();
    await saveVoiceConfig(auth, saved);
  }

  if (state === "failed") {
    throw Object.assign(new Error("Fish Audio could not train the voice model from this sample. The sample is still saved privately in SANAN EDU HUB."), { status: 502 });
  }
  return { state, ready: state === "trained" };
}

async function getStatus(auth) {
  const current = await readVoiceConfig(auth);
  if (!current || !current.modelId) return { ready: false, state: "not_configured" };

  const latest = await fishModelStatus(current.modelId);
  const state = latest.state || current.state;
  return { ready: state === "trained", state };
}

async function speakWithVoice(auth, text) {
  const fishKey = process.env.FISH_API_KEY;
  if (!fishKey) {
    throw Object.assign(new Error("The founder voice service is not configured on the server yet."), { status: 503 });
  }
  const words = String(text || "").trim();
  if (!words || words.length > 4000) {
    throw Object.assign(new Error("Provide text between 1 and 4,000 characters."), { status: 400 });
  }

  const voice = await readVoiceConfig(auth);
  if (!voice || !voice.modelId) {
    throw Object.assign(new Error("The founder voice has not been set up yet. Ask the administrator to finish Voice Setup."), { status: 409 });
  }

  if (voice.state !== "trained") {
    const latest = await fishModelStatus(voice.modelId);
    voice.state = latest.state || voice.state;
    if (voice.state !== "trained") {
      throw Object.assign(new Error("The founder voice is still being prepared. Try again shortly."), { status: 409 });
    }
  }

  const response = await fetch(FISH_BASE + "/v1/tts", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + fishKey,
      "Content-Type": "application/json",
      model: "s3-pro-free"
    },
    body: JSON.stringify({
      text: words,
      reference_id: voice.modelId,
      format: "mp3",
      latency: "normal"
    })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw Object.assign(new Error(cleanError(detail, "Voice generation failed.")), { status: 502 });
  }

  const audio = Buffer.from(await response.arrayBuffer());
  auth.responseAudio = audio;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(res, 405, { error: "Method not allowed" });
  }

  const body = getBody(req);
  const action = String(body.action || req.query.action || "");
  try {
    const auth = await authenticate(req, action === "clone");
    if (action === "clone") {
      const result = await cloneVoice(auth);
      return reply(res, result.ready ? 200 : 202, { ok: true, ...result });
    }
    if (action === "status") {
      const result = await getStatus(auth);
      return reply(res, 200, { ok: true, ...result });
    }
    if (action === "speak") {
      await speakWithVoice(auth, body.text);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Length", String(auth.responseAudio.length));
      return res.status(200).send(auth.responseAudio);
    }
    return reply(res, 400, { error: "Unknown voice action." });
  } catch (error) {
    console.error("[SANAN voice]", error && error.message ? error.message : error);
    return reply(res, error.status || 500, { error: error.message || "The voice request failed." });
  }
}
