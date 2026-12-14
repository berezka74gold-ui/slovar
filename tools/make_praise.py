# Озвучивает фразы-похвалы для конца теста (один раз): py tools/make_praise.py
# Файлы: kz/praise/<уровень>_<0|1>.mp3 и en/praise/... (0 и 1 — два голоса).
import asyncio
import os

import edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PHRASES = {
    "kz": {
        "voices": ["kk-KZ-DauletNeural", "kk-KZ-DauletNeural"],  # только Даулет
        "great": "Керемет! Бәрі дұрыс!",
        "good": "Жарайсың!",
        "ok": "Жақсы! Жалғастыр!",
        "try": "Ештеңе етпейді, тағы да көрейік!",
    },
    "en": {
        "voices": ["en-US-JennyNeural", "en-US-GuyNeural"],
        "great": "Excellent! All correct!",
        "good": "Well done!",
        "ok": "Good! Keep going!",
        "try": "Don't worry, let's try again!",
    },
}


async def main():
    for folder, p in PHRASES.items():
        out = os.path.join(ROOT, folder, "praise")
        os.makedirs(out, exist_ok=True)
        for level in ("great", "good", "ok", "try"):
            for i, v in enumerate(p["voices"]):
                await edge_tts.Communicate(p[level], v, rate="-5%").save(os.path.join(out, f"{level}_{i}.mp3"))
    print("ok")


asyncio.run(main())
