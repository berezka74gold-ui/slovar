# «Ввод слов»: маленький сервер на этом компьютере.
# Показывает словарик в браузере (http://localhost:8770/), сохраняет слова
# в kz/words.json и en/words.json, а по кнопке «Отправить на телефон» — на GitHub.
import asyncio
import hashlib
import json
import os
import subprocess
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("SLOVAR_PORT", "8770"))  # другой порт — только для проверок
FOLDER = {"kk": "kz", "en": "en"}
NAME = {"kk": "каз", "en": "англ"}
ALLOWED_ORIGINS = {f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"}
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0


def git(*args, timeout=90):
    try:
        r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=timeout,
                           creationflags=NO_WINDOW)
        return r.returncode, (r.stdout + r.stderr).strip()
    except Exception as e:  # git не найден, завис и т. п.
        return 1, str(e)


def words_path(lang):
    return os.path.join(ROOT, FOLDER[lang], "words.json")


def rel(lang):
    return f"{FOLDER[lang]}/words.json"


def has_remote():
    code, out = git("remote")
    return code == 0 and "origin" in out.split()


def status():
    remote = has_remote()
    unpushed = 0
    if remote:
        code, out = git("rev-list", "--count", "origin/main..HEAD")
        unpushed = int(out) if code == 0 and out.isdigit() else 1  # ещё ни разу не отправляли
    res = {}
    for lang in FOLDER:
        code, out = git("status", "--porcelain", "--", rel(lang), f"{FOLDER[lang]}/audio")
        res[lang] = {"remote": remote, "dirty": bool(out.strip()) or unpushed > 0}
    return res


def clean_words(raw):
    out, seen = [], set()
    if not isinstance(raw, list):
        raise ValueError("нет списка слов")
    for x in raw:
        if not isinstance(x, dict):
            continue
        wid, w, t = str(x.get("id", ""))[:40], str(x.get("w", "")).strip()[:200], str(x.get("t", "")).strip()[:200]
        if not wid or not w or not t or wid in seen:
            continue
        seen.add(wid)
        item = {"id": wid, "w": w, "t": t}
        if x.get("added"):
            item["added"] = str(x["added"])[:10]
        if x.get("audio"):
            item["audio"] = str(x["audio"])[:200]
        out.append(item)
    return out


def write_words(lang, words):
    # Одно слово — одна строка: удобно смотреть историю изменений.
    lines = ",\n".join("  " + json.dumps(x, ensure_ascii=False) for x in words)
    text = '{"words": [\n' + lines + ("\n" if lines else "") + "]}\n"
    path = words_path(lang)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(tmp, path)


# Озвучка: два голоса по очереди (какой голос у слова — зависит от его номера-id).
VOICES = {
    "kk": ["kk-KZ-DauletNeural"],  # женский голос (Айгуль) не понравился
    "en": ["en-US-JennyNeural", "en-US-GuyNeural"],
}


def voice_for(lang, wid):
    vs = VOICES[lang]
    return vs[int(hashlib.sha1(wid.encode("utf-8")).hexdigest(), 16) % len(vs)]


# Слово звучит два раза: сначала помедленнее, потом совсем медленно, между ними пауза.
RATE_FIRST = "-30%"
RATE_SECOND = "-50%"
PAUSE_SEC = 0.7
AUDIO_STYLE = f"two|{RATE_FIRST}|{RATE_SECOND}|{PAUSE_SEC}"  # поменяли — всё переозвучится


def join_mp3(first, second, out):
    """Склеивает два звука с паузой между ними (через ffmpeg)."""
    import imageio_ffmpeg

    cmd = [
        imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error",
        "-i", first, "-i", second,
        "-f", "lavfi", "-t", str(PAUSE_SEC), "-i", "anullsrc=r=24000:cl=mono",
        "-filter_complex", "[0:a]aresample=24000,aformat=channel_layouts=mono[a];"
                           "[1:a]aresample=24000,aformat=channel_layouts=mono[b];"
                           "[a][2:a][b]concat=n=3:v=0:a=1[o]",
        "-map", "[o]", "-c:a", "libmp3lame", "-b:a", "48k", "-f", "mp3", out,
    ]
    r = subprocess.run(cmd, capture_output=True, text=True, creationflags=NO_WINDOW)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg: " + r.stderr.strip()[:300])


def make_audio(lang, words):
    """Озвучивает слова, у которых ещё нет звука; лишние звуки удаляет."""
    import edge_tts

    folder = os.path.join(ROOT, FOLDER[lang], "audio")
    os.makedirs(folder, exist_ok=True)
    jobs = []
    for x in words:
        v = voice_for(lang, x["id"])
        h = hashlib.sha1((v + "|" + x["w"] + "|" + AUDIO_STYLE).encode("utf-8")).hexdigest()[:8]
        name = f"{x['id']}-{h}.mp3"
        x["audio"] = "audio/" + name
        path = os.path.join(folder, name)
        if not os.path.exists(path):
            jobs.append((x["w"], v, path))

    async def one(sem, text, v, path):
        async with sem:
            a, b = path + ".1.part", path + ".2.part"
            try:
                await edge_tts.Communicate(text, v, rate=RATE_FIRST).save(a)
                await edge_tts.Communicate(text, v, rate=RATE_SECOND).save(b)
                await asyncio.to_thread(join_mp3, a, b, path + ".part")
                os.replace(path + ".part", path)
            finally:
                for f in (a, b, path + ".part"):
                    if os.path.exists(f):
                        os.remove(f)

    async def run():
        sem = asyncio.Semaphore(4)
        await asyncio.gather(*(one(sem, *j) for j in jobs))

    if jobs:
        asyncio.run(run())
    keep = {x["audio"].split("/")[-1] for x in words}
    for f in os.listdir(folder):
        if f not in keep:
            os.remove(os.path.join(folder, f))
    return len(jobs)


def send(lang):
    if not os.path.exists(words_path(lang)):
        return False, "Слов ещё нет."
    with open(words_path(lang), encoding="utf-8") as f:
        words = clean_words(json.load(f).get("words"))
    try:
        make_audio(lang, words)
    except Exception as e:
        return False, "Не получилось озвучить слова (нет интернета?): " + str(e)
    write_words(lang, words)
    audio_rel = f"{FOLDER[lang]}/audio"
    git("add", "-A", "--", rel(lang), audio_rel)
    code, _ = git("diff", "--cached", "--quiet", "--", rel(lang), audio_rel)
    if code != 0:
        n = len(words)
        code, out = git("commit", "-m", f"Слова ({NAME[lang]}): {n}", "--", rel(lang), audio_rel)
        if code != 0:
            return False, out
    if not has_remote():
        return False, "GitHub ещё не подключён."
    code, out = git("push", "-u", "origin", "main", timeout=180)
    if code != 0:
        return False, out
    return True, "ok"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith("/api/status"):
            return self.send_json(status())
        if self.path.startswith("/tools/") or self.path.startswith("/.git"):
            return self.send_error(404)
        return super().do_GET()

    def do_POST(self):
        # Принимаем запросы только от самого словарика, не от чужих сайтов.
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self.send_json({"ok": False, "msg": "чужой запрос"}, 403)
        try:
            n = int(self.headers.get("Content-Length", 0))
            data = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return self.send_json({"ok": False, "msg": "плохие данные"}, 400)
        lang = data.get("lang")
        if lang not in FOLDER:
            return self.send_json({"ok": False, "msg": "неизвестный словарь"}, 400)
        if self.path == "/api/save":
            try:
                write_words(lang, clean_words(data.get("words")))
            except Exception as e:
                return self.send_json({"ok": False, "msg": str(e)})
            return self.send_json({"ok": True})
        if self.path == "/api/send":
            ok, msg = send(lang)
            return self.send_json({"ok": ok, "msg": msg})
        return self.send_json({"ok": False, "msg": "нет такой команды"}, 404)


if __name__ == "__main__":
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        sys.exit(0)  # уже запущен — ничего не делаем
    srv.serve_forever()
