#!/usr/bin/env python3
import os, sys, math, json, base64, re, subprocess, wave, random
from pathlib import Path

import requests
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "promo"
OUT.mkdir(parents=True, exist_ok=True)

W, H, FPS = 1280, 720, 24
SCENE_SECONDS = 6.0
SCENES = [
    ("LEARNING, REIMAGINED", "Your online space to learn, practise and grow.", "WELCOME TO SANAN EDU HUB", "intro"),
    ("YOUR LEARNING HUB", "Lessons, AI study tools and resources in one place.", "ONE STUDENT-FRIENDLY PLATFORM", "dashboard"),
    ("LESSONS THAT FIT YOU", "Watch educational videos and learn at your own pace.", "VIDEO LEARNING LIBRARY", "videos"),
    ("PRACTICE WITH AI", "Build confidence with AI flashcards and quizzes.", "ACTIVE RECALL  |  QUICK QUIZZES", "ai"),
    ("HELP WHEN YOU NEED IT", "Ask the AI Lecture Tutor. Explore with the Research Browser.", "LEARNING SUPPORT TOOLS", "tutor"),
    ("ALL YOUR RESOURCES", "Keep useful educational PDFs and pictures close.", "PDFs  |  IMAGES  |  STUDY MATERIAL", "resources"),
    ("BUILT FOR LEARNERS", "Created by Sanan Nasir, Founder and Website Administrator.", "MEET THE CREATOR", "founder"),
    ("YOUR NEXT STEP STARTS HERE", "Free access for students. Join SANAN EDU HUB today.", "LEARN  |  EXPLORE  |  GROW", "cta"),
]
DURATION = len(SCENES) * SCENE_SECONDS
TOTAL_FRAMES = int(DURATION * FPS)
SITE = "new-omega-five-24.vercel.app"
NARRATION = (
    "Meet SANAN EDU HUB, your online learning space. "
    "Watch educational lessons at your own pace. "
    "Then turn every lesson into practice with AI flashcards and quizzes. "
    "Need a concept explained? Ask the AI Lecture Tutor. "
    "Exploring a new subject? Open the Research Browser. "
    "You can also find useful PDFs and pictures for your studies. "
    "Built by Sanan Nasir, founder and website administrator, this platform brings learning resources together in one place. "
    "Ready to get started? Join SANAN EDU HUB today. "
    "Free access for students. Learn. Explore. Grow."
)

FONT_DIR = "/usr/share/fonts/truetype/dejavu"
def load_font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    return ImageFont.truetype(str(Path(FONT_DIR) / name), size)

F14 = load_font(14, True)
F16 = load_font(16, True)
F19 = load_font(19, True)
F21 = load_font(21, True)
F25 = load_font(25)
F29 = load_font(29, True)
F34 = load_font(34, True)
F42 = load_font(42, True)
F48 = load_font(48, True)
F52 = load_font(52, True)
F64 = load_font(64, True)
F72 = load_font(72, True)

# Pre-rendered midnight-teal gradient and fine technical grid.
yy, xx = np.mgrid[0:H, 0:W]
glow = np.exp(-(((xx - 250) / 520.0) ** 2 + ((yy - 140) / 430.0) ** 2))
base = np.zeros((H, W, 3), dtype=np.uint8)
base[:, :, 0] = 4 + (glow * 2).astype(np.uint8)
base[:, :, 1] = 10 + (glow * 18).astype(np.uint8)
base[:, :, 2] = 22 + (glow * 29).astype(np.uint8)
BASE = Image.fromarray(base, "RGB").convert("RGBA")
PARTICLES = []
rng = random.Random(1430)
for _ in range(72):
    PARTICLES.append((rng.randint(0, W), rng.randint(0, H), rng.uniform(8, 34), rng.uniform(0, math.tau), rng.randint(1, 3)))

def rounded(d, box, radius, fill, outline=None, width=1):
    d.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)

def label(d, xy, text, font, fill, anchor=None):
    d.text(xy, text, font=font, fill=fill, anchor=anchor)

def draw_background(t, scene):
    im = BASE.copy()
    d = ImageDraw.Draw(im, "RGBA")
    # Moving light beams and grid lines create motion even between scene changes.
    shift = int((t * 18) % 90)
    for x in range(-80 + shift, W + 80, 90):
        d.line((x, 0, x - 170, H), fill=(38, 105, 124, 24), width=1)
    for y in range(55, H, 72):
        d.line((0, y, W, y), fill=(30, 99, 113, 18), width=1)
    beam_x = int((t * 145 + scene * 170) % (W + 500)) - 250
    d.polygon([(beam_x, 0), (beam_x + 110, 0), (beam_x - 200, H), (beam_x - 300, H)], fill=(0, 211, 190, 10))
    for px, py, speed, phase, radius in PARTICLES:
        x = (px + t * speed * 2.0) % W
        y = (py + math.sin(t * 0.85 + phase) * 24) % H
        alpha = int(65 + 45 * (0.5 + 0.5 * math.sin(t * 2.1 + phase)))
        d.ellipse((x-radius, y-radius, x+radius, y+radius), fill=(75, 238, 219, alpha))
    # Soft animated halo behind the content.
    pulse = 0.5 + 0.5 * math.sin(t * 2.1)
    d.ellipse((870-int(20*pulse), 70-int(12*pulse), 1320+int(20*pulse), 520+int(12*pulse)),
              outline=(0, 208, 184, 24 + int(25*pulse)), width=3)
    return im

def draw_header(d, scene_no):
    rounded(d, (62, 42, 112, 92), 13, (0, 224, 190, 255))
    label(d, (87, 67), "S", F29, (4, 24, 31, 255), "mm")
    label(d, (128, 67), "SANAN EDU HUB", F19, (233, 248, 249, 255), "lm")
    label(d, (1218, 67), f"{scene_no+1:02d} / 08", F14, (132, 180, 188, 255), "rm")

def draw_laptop(d, mode, p, t):
    # Ambient glow, screen frame and aluminium base.
    pulse = 0.5 + 0.5 * math.sin(t * 3.2)
    d.ellipse((630, 92, 1240, 545), fill=(0, 190, 175, 10 + int(12*pulse)))
    rounded(d, (672, 112, 1178, 466), 24, (71, 91, 104, 255), (135, 180, 188, 230), 3)
    rounded(d, (684, 124, 1166, 452), 15, (3, 12, 22, 255), (0, 218, 190, 180), 2)
    # Screen top browser chrome.
    rounded(d, (696, 138, 1154, 178), 9, (13, 24, 36, 255))
    for k, col in enumerate([(255, 98, 99, 255), (255, 190, 78, 255), (63, 211, 139, 255)]):
        d.ellipse((710+k*19, 151, 719+k*19, 160), fill=col)
    label(d, (765, 158), SITE, load_font(11), (153, 182, 194, 255), "lm")
    # App header.
    label(d, (713, 198), "SANAN EDU HUB", F16, (231, 246, 247, 255), "lm")
    label(d, (1140, 198), "LEARN   RESOURCES   PROFILE", load_font(10, True), (111, 211, 199, 255), "rm")
    d.line((710, 214, 1142, 214), fill=(64, 112, 123, 150), width=1)
    if mode == "dashboard":
        label(d, (714, 240), "Your learning space", F21, (244, 250, 251, 255))
        label(d, (714, 267), "Study. Practise. Grow.", load_font(12), (145, 178, 187, 255))
        names = [("LECTURES", "Watch lessons"), ("AI STUDY", "Flashcards + quizzes"), ("RESOURCES", "PDFs + pictures")]
        for i, (head, sub) in enumerate(names):
            x = 710 + i * 145
            rounded(d, (x, 301, x+132, 408), 12, (12, 43, 55, 255), (0, 194, 174, 125), 1)
            d.ellipse((x+14, 316, x+39, 341), fill=(0, 218, 185, 235))
            label(d, (x+14, 361), head, load_font(11, True), (225, 248, 247, 255))
            label(d, (x+14, 381), sub, load_font(9), (157, 195, 199, 255))
            d.rounded_rectangle((x+14, 394, x+118, 400), radius=3, fill=(28, 94, 105, 255))
            d.rounded_rectangle((x+14, 394, x+14+int(72+38*pulse), 400), radius=3, fill=(0, 216, 185, 255))
    elif mode == "videos":
        label(d, (714, 239), "Video learning library", F19, (244, 250, 251, 255))
        for i in range(3):
            x = 710 + i*145
            rounded(d, (x, 274, x+132, 401), 11, (10, 42, 54, 255), (0, 173, 162, 115), 1)
            rounded(d, (x+8, 282, x+124, 344), 7, (13+i*5, 64+i*5, 78+i*4, 255))
            # moving abstract lecture waveform.
            for j in range(8):
                bh = 7 + int((14 + 12*math.sin(t*3+j*0.9+i))*abs(math.sin(t*1.8+j)))
                d.rounded_rectangle((x+14+j*13, 336-bh, x+20+j*13, 336), radius=2, fill=(0, 217, 184, 210))
            cx, cy = x+66, 313
            d.ellipse((cx-13, cy-13, cx+13, cy+13), fill=(0, 224, 190, 235))
            d.polygon([(cx-3,cy-7),(cx-3,cy+7),(cx+7,cy)], fill=(5, 27, 36, 255))
            d.rectangle((x+12, 357, x+112, 363), fill=(42, 82, 91, 255))
            d.rectangle((x+12, 357, x+12+int(34+50*p), 363), fill=(0, 212, 182, 255))
            label(d, (x+12, 379), ["ENGLISH LESSON", "SCIENCE CLASS", "STUDY SESSION"][i], load_font(9, True), (207, 233, 235, 255))
    elif mode == "ai":
        label(d, (714, 239), "AI study practice", F19, (244, 250, 251, 255))
        # A card that flips by narrowing around its centre and revealing the reverse.
        width = max(30, int(180 * abs(math.cos(p * math.pi * 2.0))))
        cx = 805
        if math.cos(p * math.pi * 2.0) >= 0:
            card_title, card_text = "FLASHCARD", "What is active recall?"
        else:
            card_title, card_text = "ANSWER", "Remember, retrieve, repeat."
        rounded(d, (cx-width//2, 276, cx+width//2, 396), 12, (13, 67, 78, 255), (0, 225, 190, 190), 2)
        if width > 100:
            label(d, (cx, 302), card_title, load_font(10, True), (0, 232, 195, 255), "mm")
            label(d, (cx, 342), card_text, load_font(12, True), (239, 251, 251, 255), "mm")
        rounded(d, (916, 276, 1139, 396), 12, (10, 36, 49, 255), (52, 135, 144, 180), 1)
        label(d, (936, 298), "QUICK QUIZ", load_font(10, True), (0, 226, 190, 255))
        for j, opt in enumerate(["A. Review notes", "B. Recall from memory", "C. Skip practice"]):
            y = 321+j*22
            rounded(d, (930, y, 1124, y+17), 5, (15, 61, 72, 255) if j == 1 else (12, 42, 53, 255))
            label(d, (939, y+8), opt, load_font(9, True), (233, 249, 248, 255), "lm")
        label(d, (925, 423), "ANSWER SAVED  ✓", load_font(9, True), (0, 226, 190, 255))
    elif mode == "tutor":
        label(d, (714, 239), "AI learning support", F19, (244, 250, 251, 255))
        rounded(d, (710, 270, 934, 414), 11, (8, 36, 48, 255), (0, 180, 165, 130), 1)
        label(d, (727, 291), "AI LECTURE TUTOR", load_font(10, True), (0, 227, 189, 255))
        rounded(d, (725, 307, 903, 336), 8, (16, 69, 81, 255))
        label(d, (736, 322), "Explain this concept simply.", load_font(9), (224, 246, 246, 255), "lm")
        rounded(d, (743, 348, 917, 389), 8, (13, 52, 66, 255))
        label(d, (754, 365), "Let's break it into steps.", load_font(9), (195, 229, 230, 255), "lm")
        for j in range(3):
            d.ellipse((889+j*8, 395, 894+j*8, 400), fill=(0, 224, 188, 130+int(100*pulse)))
        rounded(d, (947, 270, 1143, 414), 11, (8, 36, 48, 255), (0, 180, 165, 130), 1)
        label(d, (964, 291), "RESEARCH BROWSER", load_font(10, True), (0, 227, 189, 255))
        for j, txt in enumerate(["Topic overview", "Key findings", "Suggested reading"]):
            y = 316+j*30
            d.ellipse((964, y, 972, y+8), fill=(0, 221, 185, 230))
            label(d, (982, y+5), txt, load_font(9), (213, 238, 239, 255), "lm")
        d.rectangle((964, 405, 1125, 410), fill=(31, 82, 94, 255))
        d.rectangle((964, 405, 964+int(70+80*pulse), 410), fill=(0, 215, 181, 255))
    elif mode == "resources":
        label(d, (714, 239), "Study resources", F19, (244, 250, 251, 255))
        # Moving paper stack.
        for i in range(3):
            x = 716+i*75
            y = 276-int(5*math.sin(t*2+i))
            rounded(d, (x, y, x+64, y+112), 7, (224, 239, 238, 255) if i == 0 else (190, 222, 221, 255), (0, 196, 177, 140), 1)
            d.rectangle((x+12, y+14, x+52, y+20), fill=(0, 137, 132, 255))
            for j in range(4):
                d.rectangle((x+12, y+33+j*13, x+52-(j%2)*8, y+36+j*13), fill=(93, 128, 139, 170))
            label(d, (x+32, y+96), "PDF", load_font(9, True), (12, 50, 58, 255), "mm")
        rounded(d, (956, 276, 1140, 401), 10, (10, 41, 55, 255), (0, 183, 170, 130), 1)
        for i in range(4):
            x = 969+(i%2)*79
            y = 288+(i//2)*52
            rounded(d, (x, y, x+68, y+42), 6, [(15, 93, 92, 255), (24, 65, 103, 255), (20, 103, 90, 255), (43, 71, 104, 255)][i])
            d.ellipse((x+37, y+7, x+58, y+28), fill=(0, 224, 188, 145))
            d.line((x+8, y+32, x+58, y+32), fill=(180, 223, 221, 180), width=2)
    # Laptop hinge and base.
    d.polygon([(640, 466), (1209, 466), (1260, 514), (590, 514)], fill=(55, 72, 84, 255), outline=(128, 165, 177, 230))
    d.line((644, 467, 1206, 467), fill=(0, 233, 194, 240), width=3)
    d.polygon([(826, 474), (1028, 474), (1054, 498), (800, 498)], fill=(27, 43, 54, 255), outline=(92, 126, 138, 170))
    d.line((590, 514, 1260, 514), fill=(171, 193, 202, 170), width=2)

def draw_intro(d, p, t):
    cx, cy = 943, 355
    for radius, width, speed in [(220, 2, 0.20), (170, 2, -0.28), (118, 4, 0.45)]:
        a = int((t*speed*120) % 360)
        d.arc((cx-radius, cy-radius, cx+radius, cy+radius), a, a+255, fill=(0, 230, 191, 145), width=width)
    for i in range(10):
        angle = t*0.95 + i*math.tau/10
        x = cx + math.cos(angle)*190
        y = cy + math.sin(angle)*135
        d.ellipse((x-5,y-5,x+5,y+5), fill=(93, 249, 224, 230))
    s = 92 + int(8*math.sin(t*3))
    rounded(d, (cx-s//2, cy-s//2, cx+s//2, cy+s//2), 22, (0, 220, 188, 255), (190, 255, 245, 240), 2)
    label(d, (cx, cy), "S", F72, (4, 25, 32, 255), "mm")

def draw_founder(d, p, t):
    cx, cy = 930, 337
    pulse = 0.5 + 0.5*math.sin(t*2.6)
    for r in [158, 128, 96]:
        d.ellipse((cx-r, cy-r, cx+r, cy+r), outline=(0, 224, 190, 95+int(80*pulse)), width=2)
    d.ellipse((cx-80, cy-80, cx+80, cy+80), fill=(0, 205, 177, 240), outline=(207, 255, 245, 240), width=4)
    label(d, (cx, cy-2), "SN", F64, (4, 27, 34, 255), "mm")
    label(d, (cx, 466), "FOUNDER PROFILE", F16, (0, 229, 191, 255), "mm")
    # Orbiting nodes.
    for i in range(6):
        a = t*0.7+i*math.tau/6
        x, y = cx+math.cos(a)*145, cy+math.sin(a)*145
        d.ellipse((x-7,y-7,x+7,y+7), fill=(105, 249, 225, 240))

def draw_cta(d, p, t):
    cx, cy = 947, 345
    pulse = 0.5 + 0.5*math.sin(t*3.4)
    for r in [206, 166, 124]:
        d.ellipse((cx-r,cy-r,cx+r,cy+r), outline=(0, 223, 187, 55+int(75*pulse)), width=2)
    rounded(d, (cx-102, cy-51, cx+102, cy+51), 20, (0, 221, 184, 255), (204, 255, 245, 230), 2)
    label(d, (cx, cy-2), "JOIN NOW", F29, (3, 29, 36, 255), "mm")
    for i in range(5):
        y = 224+i*57
        x = 1090 + int(14*math.sin(t*1.8+i))
        d.line((x, y, x+65, y-10), fill=(0, 226, 189, 75), width=2)

def render_frame(scene_idx, local_t, global_t):
    title, subtitle, tag, mode = SCENES[scene_idx]
    im = draw_background(global_t, scene_idx)
    d = ImageDraw.Draw(im, "RGBA")
    draw_header(d, scene_idx)
    # Content panel glides into place on every cut.
    enter = min(1.0, local_t/0.42)
    slide = int((1-enter)*48)
    rounded(d, (55, 139+slide, 1225, 610+slide), 27, (5, 19, 31, 200), (0, 195, 179, 95), 2)
    label(d, (96, 205+slide), tag, F16, (0, 232, 194, 255))
    title_font = F48 if len(title) < 24 else F42
    label(d, (96, 276+slide), title, title_font, (244, 250, 252, 255))
    # Accent line extends as the title settles.
    line_w = int(300*min(1.0, local_t/0.9))
    rounded(d, (96, 350+slide, 96+line_w, 354+slide), 2, (0, 221, 187, 255))
    # Short supporting copy.
    label(d, (96, 393+slide), subtitle, load_font(19), (175, 208, 216, 255))
    if mode in ("dashboard","videos","ai","tutor","resources"):
        draw_laptop(d, mode, local_t/SCENE_SECONDS, global_t)
    elif mode == "intro":
        draw_intro(d, local_t/SCENE_SECONDS, global_t)
    elif mode == "founder":
        draw_founder(d, local_t/SCENE_SECONDS, global_t)
        label(d, (730, 540), "SANAN NASIR", F34, (245, 251, 252, 255), "mm")
        label(d, (930, 577), "Founder & Website Administrator", load_font(16), (164, 207, 211, 255), "mm")
    elif mode == "cta":
        draw_cta(d, local_t/SCENE_SECONDS, global_t)
        label(d, (946, 503), "FREE ACCESS FOR STUDENTS", F16, (0, 236, 198, 255), "mm")
        label(d, (946, 548), SITE, load_font(16, True), (238, 248, 249, 255), "mm")
    # Footer rhythm and kinetic progress bar.
    d.line((78, 646, 1202, 646), fill=(51, 87, 97, 150), width=2)
    progress = (scene_idx + local_t/SCENE_SECONDS) / len(SCENES)
    d.rounded_rectangle((78, 643, 78+int(1124*progress), 649), radius=3, fill=(0, 222, 187, 255))
    label(d, (80, 676), "LEARN  •  EXPLORE  •  GROW", F14, (138, 180, 188, 255))
    label(d, (1200, 676), "SANAN EDU HUB", F14, (138, 180, 188, 255), "ra")
    # Quick cinematic fade on scene boundaries.
    fade = min(1.0, local_t/0.28, (SCENE_SECONDS-local_t)/0.28)
    if fade < 1:
        black = Image.new("RGBA", (W,H), (0,0,0,int(255*(1-max(0,fade)))))
        im = Image.alpha_composite(im, black)
    return im.convert("RGB")

def generate_voiceover():
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY secret is missing from GitHub Actions. No robotic fallback voice will be used.")
    # Gemini 3.8 Flash TTS has a free standard tier in Google AI Studio.
    model = "gemini-3.8-flash-tts"
    style = (
        "Warm, natural, upbeat young adult male commercial narrator. "
        "Friendly and confident, with expressive pitch movement, crisp clear international English, "
        "natural conversational pacing, varied emphasis and short pauses. "
        "Sound like a real energetic presenter talking directly to students, not a flat synthetic reader."
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "contents": [{
            "role": "user",
            "parts": [{
                "text": NARRATION,
                "speechMetadata": {"style": style}
            }]
        }],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": "Puck"}
                }
            }
        }
    }
    response = requests.post(
        url,
        headers={"x-goog-api-key": key, "Content-Type": "application/json"},
        json=body,
        timeout=240
    )
    if response.status_code != 200:
        raise RuntimeError("Gemini natural voiceover request failed: HTTP " + str(response.status_code) + " " + response.text[:1200])
    data = response.json()
    inline = None
    mime = ""
    for candidate in data.get("candidates", []):
        for part in candidate.get("content", {}).get("parts", []):
            payload = part.get("inlineData") or part.get("inline_data")
            if payload and payload.get("data"):
                inline = payload["data"]
                mime = payload.get("mimeType") or payload.get("mime_type") or ""
                break
        if inline:
            break
    if not inline:
        raise RuntimeError("Gemini TTS returned no audio data. " + json.dumps(data)[:1200])
    raw = base64.b64decode(inline)
    voice_path = OUT / "SANAN_EDU_HUB_Voiceover_V2.wav"
    # Newer TTS responses can be complete WAV files. Earlier PCM responses need a WAV header.
    if raw[:4] == b"RIFF":
        voice_path.write_bytes(raw)
    else:
        sample_rate_match = re.search(r"rate=(\d+)", mime)
        sample_rate = int(sample_rate_match.group(1)) if sample_rate_match else 24000
        with wave.open(str(voice_path), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(raw)
    return voice_path

def make_music_and_sfx():
    sr = 48000
    n = int(DURATION * sr)
    t = np.arange(n, dtype=np.float32) / sr
    music = np.zeros(n, dtype=np.float32)
    # Original, royalty-free synth bed: warm pads, arpeggio and restrained pulse.
    chord_sets = [
        [146.83, 220.00, 293.66], [116.54, 174.61, 233.08],
        [130.81, 196.00, 261.63], [98.00, 146.83, 196.00]
    ]
    beat = 60.0 / 108.0
    for sec in range(0, int(DURATION)+1, 6):
        chord = chord_sets[(sec//6) % len(chord_sets)]
        mask = (t >= sec) & (t < min(DURATION, sec+6))
        local = np.maximum(0, t[mask]-sec)
        env = np.minimum(1, local/0.7) * np.minimum(1, (6-local)/0.8)
        pad = sum(np.sin(2*np.pi*f*t[mask] + 0.13*np.sin(2*np.pi*0.13*t[mask])) for f in chord) / 3
        music[mask] += 0.105 * env * pad
    # Soft rhythmic bass pulses and bright plucks.
    for b in np.arange(0, DURATION, beat):
        idx = int(b*sr)
        ln = min(int(0.42*sr), n-idx)
        if ln <= 0: continue
        tt = np.arange(ln, dtype=np.float32)/sr
        env = np.exp(-tt*9.0)
        music[idx:idx+ln] += 0.11*np.sin(2*np.pi*(52+12*np.exp(-tt*8))*tt)*env
        # Every second beat, add a bell-like arpeggio.
        if int(round(b/beat)) % 2 == 0:
            music[idx:idx+ln] += 0.045*(np.sin(2*np.pi*659.25*tt)+0.55*np.sin(2*np.pi*987.77*tt))*np.exp(-tt*5.5)
    music = np.tanh(music*1.3)*0.60
    # Stereo widening, subtle.
    stereo_music = np.column_stack((music, np.roll(music, 420))).astype(np.float32)

    sfx = np.zeros(n, dtype=np.float32)
    rng = np.random.default_rng(1430)
    def add_segment(start, duration, signal, gain=1.0):
        i0 = max(0, int(start*sr))
        i1 = min(n, i0+len(signal))
        if i1 > i0:
            sfx[i0:i1] += signal[:i1-i0]*gain
    def whoosh(start, duration=0.75, gain=0.22):
        ln=int(duration*sr); tt=np.arange(ln,dtype=np.float32)/sr
        noise=rng.normal(0,1,ln).astype(np.float32)
        # A smoothed noise sweep with an airy rising tone.
        kernel=np.ones(70,dtype=np.float32)/70
        smooth=np.convolve(noise,kernel,mode="same")
        env=np.sin(np.pi*np.clip(tt/duration,0,1))**1.7
        sweep=np.sin(2*np.pi*(180+620*tt/duration)*tt)
        add_segment(start,duration,(smooth*0.85+sweep*0.15)*env,gain)
    def impact(start, gain=0.36):
        ln=int(1.15*sr); tt=np.arange(ln,dtype=np.float32)/sr
        f=58+115*np.exp(-tt*8)
        phase=2*np.pi*np.cumsum(f)/sr
        sub=np.sin(phase)*np.exp(-tt*5.3)
        click=rng.normal(0,1,ln).astype(np.float32)*np.exp(-tt*34)
        add_segment(start,1.15,sub*0.72+click*0.10,gain)
    def tick(start, gain=0.11):
        ln=int(0.13*sr); tt=np.arange(ln,dtype=np.float32)/sr
        tone=np.sin(2*np.pi*(1450-400*tt)*tt)*np.exp(-tt*34)
        add_segment(start,0.13,tone,gain)
    # Logo sting, scene transitions, interface taps, paper swipe and final logo hit.
    impact(0.08,0.45); whoosh(0.45,1.0,0.22); tick(3.0,0.16)
    for s in [5.9,11.9,17.9,23.9,29.9,35.9,41.9]:
        whoosh(s,0.85,0.26); impact(s+0.55,0.20)
    for s in [13.2,14.0,19.8,21.1,25.5,27.0,31.2,33.1]:
        tick(s,0.10)
    impact(46.8,0.42)
    sfx = np.tanh(sfx*1.5)*0.82
    stereo_sfx = np.column_stack((sfx, np.roll(sfx, 210))).astype(np.float32)

    music_path = OUT / "promo_music.wav"
    sfx_path = OUT / "promo_sfx.wav"
    for path, audio in [(music_path, stereo_music), (sfx_path, stereo_sfx)]:
        pcm = (np.clip(audio,-1,1)*32767).astype("<i2")
        with wave.open(str(path), "wb") as wf:
            wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr); wf.writeframes(pcm.tobytes())
    return music_path, sfx_path

def main():
    voice = generate_voiceover()
    music_path, sfx_path = make_music_and_sfx()
    silent = OUT / "SANAN_EDU_HUB_Promo_V2_Silent.mp4"
    final = OUT / "SANAN_EDU_HUB_Promo_V2.mp4"
    poster = OUT / "SANAN_EDU_HUB_Promo_V2_Poster.png"

    # Render frames directly into FFmpeg, avoiding a large temporary PNG sequence.
    cmd = [
        "ffmpeg","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}",
        "-r",str(FPS),"-i","-","-an","-c:v","libx264","-preset","veryfast",
        "-crf","19","-pix_fmt","yuv420p","-movflags","+faststart",str(silent)
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    try:
        for frame_no in range(TOTAL_FRAMES):
            scene_idx = min(len(SCENES)-1, int(frame_no/(SCENE_SECONDS*FPS)))
            local_t = (frame_no/FPS) - scene_idx*SCENE_SECONDS
            global_t = frame_no/FPS
            frame = render_frame(scene_idx, local_t, global_t)
            if frame_no == int((DURATION-1.3)*FPS):
                frame.save(poster)
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        stderr = proc.stderr.read().decode("utf-8", "replace")
        rc = proc.wait()
        if rc != 0:
            raise RuntimeError("FFmpeg video render failed: " + stderr[-2500:])
    finally:
        if proc.poll() is None:
            proc.kill()

    mix = (
        "[1:a]adelay=1000|1000,volume=1.12,highpass=f=75,lowpass=f=11500[voice];"
        "[2:a]volume=0.25[music];"
        "[3:a]volume=0.80[sfx];"
        "[voice][music][sfx]amix=inputs=3:duration=longest:dropout_transition=1,"
        "alimiter=limit=0.94[outa]"
    )
    mux = [
        "ffmpeg","-y","-i",str(silent),"-i",str(voice),"-i",str(music_path),"-i",str(sfx_path),
        "-filter_complex",mix,"-map","0:v","-map","[outa]","-c:v","copy",
        "-c:a","aac","-b:a","192k","-shortest","-movflags","+faststart",str(final)
    ]
    run = subprocess.run(mux, capture_output=True, text=True)
    if run.returncode != 0:
        raise RuntimeError("FFmpeg audio mix failed: " + run.stderr[-2500:])

    # Keep the public project folder lean. The finished video, poster and voiceover are retained.
    for path in [silent, music_path, sfx_path]:
        try: path.unlink()
        except FileNotFoundError: pass
    try: (OUT / "PROMO_BUILD_STATUS.txt").write_text(
        "SUCCESS\nSANAN EDU HUB promotional video V2 built with Gemini natural-sounding TTS, original animated visuals, music and sound effects.\n",
        encoding="utf-8")
    except Exception: pass
    print("PROMO_BUILD_SUCCESS", final, final.stat().st_size)

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        (OUT / "PROMO_BUILD_STATUS.txt").write_text("FAILED\n" + str(exc) + "\n", encoding="utf-8")
        raise
