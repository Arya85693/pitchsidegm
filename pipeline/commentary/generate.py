"""
Records the spoken commentary with Kokoro (two voices, run on this computer) into public/audio/commentary:
the phrases packed into lines.bin, each name and club in a file of its own.

    npx tsx scripts/commentary-names.ts                       # the names to say (build/names.json)
    <venv python> pipeline/commentary/generate.py --tools <voice-tools> phrases
    <venv python> pipeline/commentary/generate.py --tools <voice-tools> names --shard 0/4   (and 1/4, 2/4, 3/4 side by side)
    <venv python> pipeline/commentary/generate.py --tools <voice-tools> say Gyökeres hu   # how one name comes out
    <venv python> pipeline/commentary/generate.py --tools <voice-tools> pack              # repack the phrases (phrases does it too)

<voice-tools> holds kokoro-82m/ (the model and voices) and the Python environment with kokoro,
espeakng-loader and lameenc; it is not part of the repository. Files already made are skipped, so a
run can stop and pick up again.

Names are said the way English TV commentators say them: a hand-checked list first
(pronunciations.json, from the Premier League's and UEFA's guides), then English names as English,
then names written in English letters from languages espeak-ng can't read in that form (Korean,
Japanese, Russian, Arabic...) as they look, and the rest by espeak-ng in the player's language, with
each foreign sound turned into the nearest one an English commentator uses.
"""
import argparse, json, os, re, sys, unicodedata, warnings
from pathlib import Path

warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
OUT = REPO / "public" / "audio" / "commentary"
# Each phrase clip is recorded here, then all of them are packed into one file the game fetches at once.
CLIPS = HERE / "build" / "clips"
VOICES = {"lead": "bm_george", "co": "bm_fable"}
RATE = 24000
EXCITED_SPEED = 1.1
NUMBERS = ["nil", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]


def file_id(key: str) -> str:
    """The same 32-bit FNV-1a as src/ui/commentary/names.ts, in base 36."""
    h = 0x811C9DC5
    for ch in key:
        # JavaScript hashes UTF-16 code units; names here stay in the Basic Multilingual Plane.
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    digits, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
    while True:
        h, r = divmod(h, 36)
        out = digits[r] + out
        if h == 0:
            return out


def name_key(called: str) -> str:
    return unicodedata.normalize("NFC", called).lower().strip()


# ------------------------------------------------------------------ pronunciation

def espeak():
    import espeakng_loader
    from phonemizer.backend.espeak.wrapper import EspeakWrapper
    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    from phonemizer import phonemize
    return phonemize


_phonemize = None


def native(text: str, lang: str) -> str:
    global _phonemize
    _phonemize = _phonemize or espeak()
    return _phonemize(text, language=lang, backend="espeak", with_stress=True, preserve_punctuation=False).strip()


# Language habits first, then the sounds every language shares.
LANG_TV = {
    "pt": [("ɐ̃ŋ", "an"), ("ẽŋ", "ɛn"), ("ĩŋ", "iːn"), ("õŋ", "ɒn"), ("ũŋ", "uːn"), ("([aeiɛɔ])ʊ(?=[^aeiouɐɛɔˈː])", r"\1l"), ("[uʊ]ŋ", "ɒn"), ("ɐ̃(?=[mn])", "ɑː"), ("ɐ̃", "ɑːn"), ("ɐ", "a"), ("ʊʃ", "ɒs"), ("ʃ$", "s"), ("ʊ$", "əʊ"), ("ʊ", "uː"), ("ɨ", "ɪ")],
    "pt-br": [("ɐ̃ŋ", "an"), ("ẽŋ", "ɛn"), ("ĩŋ", "iːn"), ("õŋ", "ɒn"), ("ũŋ", "uːn"), ("([aeiɛɔ])[ʊw](?=[^aeiouɐɛɔˈː])", r"\1l"), ("[uʊ]ŋ", "ɒn"), ("ɐ̃(?=[mn])", "ɑː"), ("ɐ̃", "ɑːn"), ("ɐ", "a"), ("æ", "a"), ("ʊs", "ɒs"), ("ʊ$", "əʊ"), ("ʊ", "uː"), ("ɪ$", "iː")],
    # Spanish as British TV says it: García "gar-SEE-a", Fernández "fer-NAN-dez", the e short.
    "es": [("x", "h"), ("ð", "d"), ("β", "b"), ("ɣ", "ɡ"), ("θ$", "z"), ("θ", "s"), ("e(?![ɪː])", "ɛ")],
    "it": [("e(?![ɪː])", "ɛ"), ("o(?![ʊː])", "ɒ")],
    "ca": [("ð", "d"), ("β", "b"), ("ɣ", "ɡ")],
    "eu": [("ð", "d"), ("β", "b"), ("ɣ", "ɡ")],
    "fr-fr": [("ɑ̃", "ɒn"), ("ɔ̃", "ɒn"), ("ɛ̃", "an"), ("œ̃", "an")],
    "de": [("ɐ", "ə"), ("ɜ$", "ə"), ("x", "k")],
    "nl": [("ɵ", "ʌ"), ("x", "h"), ("ɣ", "h"), ("œy", "aʊ"), ("ɛi", "aɪ"), ("ʋ", "v")],
    "tr": [("ɯ", "ɪ")],
    "nb": [("ʉ", "uː")], "sv": [("ʉ", "uː")], "da": [("ð", "d")],
}
TV = [("øː", "ɜː"), ("ø", "ɜː"), ("œ", "ɜː"), ("yː", "uː"), ("y", "uː"), ("ʏ", "ʊ"), ("ʉ", "uː"),
      ("ɟ", "j"), ("c", "tj"), ("x", "k"), ("χ", "k"), ("ʁ", "ɹ"), ("ʀ", "ɹ"), ("ɾ", "ɹ"), ("r", "ɹ"),
      ("ɲ", "nj"), ("ʎ", "lj"), ("ɣ", "ɡ"), ("β", "b"), ("ɨ", "ɪ"), ("ɯ", "uː"), ("ɐ", "ə"),
      ("ç", "ʃ"), ("ʂ", "ʃ"), ("ʐ", "ʒ"), ("ɕ", "ʃ"), ("ʑ", "ʒ"), ("ɫ", "l"), ("ʋ", "v"), ("ɦ", "h"),
      ("̃", ""), ("ʔ", ""), ("ɑ(?!ː)", "ɑː"), ("e(?![ːɪə])", "eɪ"), ("o(?![ːʊ])", "ɒ"), ("ːː", "ː"),
      ("([bdfɡklmnpstvz])\\1", r"\1"), ("ŋ(?=[tdsʃ])", "n")]


def to_tv(ipa: str, lang: str) -> str:
    ipa = re.sub(r"\([a-z-]+\)", "", ipa)
    for a, b in LANG_TV.get(lang, []):
        ipa = re.sub(a, b, ipa)
    for a, b in TV:
        ipa = re.sub(a, b, ipa)
    return ipa.replace(" ", "").strip()


# Names written in English letters from languages espeak can't read in that form: read as they look,
# stressed on the last syllable but one.
TRANSLIT = [("dzh", "dʒ"), ("sch", "ʃ"), ("tch", "tʃ"), ("sh", "ʃ"), ("ch", "tʃ"), ("zh", "ʒ"), ("kh", "k"), ("gh", "ɡ"), ("ph", "f"),
            ("th", "t"), ("ts", "ts"), ("tz", "ts"), ("dj", "dʒ"), ("ng$", "ŋ"), ("aa", "ɑː"), ("ee", "iː"), ("oo", "uː"), ("ou", "uː"),
            ("ai", "aɪ"), ("ay", "aɪ"), ("ei", "eɪ"), ("ey", "eɪ"), ("au", "aʊ"), ("j", "dʒ"), ("y(?=[aeiou])", "j"), ("y", "ɪ"),
            ("c", "k"), ("q", "k"), ("x", "ks"), ("g", "ɡ"), ("r", "ɹ"), ("a", "a"), ("e", "ɛ"), ("o", "ɒ"), ("u", "uː"), ("i", "iː")]
VOWEL = re.compile(r"(ɑː|iː|uː|aɪ|eɪ|aʊ|a|ɛ|ɒ|ɪ)")


def translit(word: str) -> str:
    s = unicodedata.normalize("NFKD", word.lower())
    s = "".join(ch for ch in s if not unicodedata.combining(ch) and (ch.isalpha() or ch in " -'"))
    parts = []
    for w in re.split(r"[\s-]+", s):
        if not w:
            continue
        out, i = "", 0
        while i < len(w):
            for a, b in TRANSLIT:
                m = re.match(a, w[i:]) if not a.endswith("$") else (re.match(a, w[i:]) if w[i:] == a[:-1] else None)
                if m:
                    out += b
                    i += len(m.group(0))
                    break
            else:
                out += w[i] if w[i].isalpha() else ""
                i += 1
        nuclei = [m.start() for m in VOWEL.finditer(out)]
        if nuclei:
            at = nuclei[-2] if len(nuclei) > 1 else nuclei[0]
            onset = at - 1 if at > 0 and not VOWEL.match(out[at - 1]) else at
            out = out[:onset] + "ˈ" + out[onset:]
            out = out.replace("tˈʃ", "ˈtʃ").replace("dˈʒ", "ˈdʒ").replace("tˈs", "ˈts")
        parts.append(re.sub(r"([bdfɡklmnpstvz])\1", r"\1", out))
    return " ".join(parts)


# Syllables English would read as letters or words of their own.
ALONE = {"a": "a", "e": "ɛ", "i": "iː", "o": "əʊ", "u": "uː", "ay": "eɪ", "ee": "iː", "oo": "uː", "eh": "ɛ", "ah": "ɑː", "uh": "ə",
         # Syllables English reads wrongly on their own (a Roman numeral, letters spelled out, French "chez").
         "iv": "ɪv", "id": "ɪd", "ick": "ɪk", "ih": "ɪ", "chez": "tʃɛz", "cher": "tʃɜː", "chev": "tʃɛv", "nich": "nɪtʃ",
         "byoo": "bjuː", "fyoo": "fjuː", "dyair": "djeə", "gvar": "ɡvɑː", "gya": "ɡjɑː", "hrosh": "hɹɒʃ", "kva": "kvɑː",
         "kvair": "kveə", "reesh": "ɹiːʃ", "shcreen": "ʃkɹiːn", "shpor": "ʃpɔː", "shtet": "ʃtɛt", "ya": "jɑː", "ras": "ɹas",
         "son": "sɒn", "deh": "dɛ", "leh": "lɛ", "seh": "sɛ", "teh": "tɛ", "gnab": "ɡnab"}


def respell(text: str) -> str:
    """A respelling like "sob-OSS-lye": each syllable read as English, stress on the capitals."""
    syl = [s for s in re.split(r"[-\s]+", text) if s]
    out = ""
    for s in syl:
        ipa = ALONE.get(s.lower()) or native(s.lower(), "en-gb").replace("ˈ", "").replace("ˌ", "")
        out += ("ˈ" if s.isupper() and len(syl) > 1 else "") + ipa
    return out.replace(" ", "")


OVERRIDES = None


def pronounce(text: str, lang: str):
    """What Kokoro is given for a name: plain text (English names) or [text](/sounds/)."""
    global OVERRIDES
    if OVERRIDES is None:
        raw = json.loads((HERE / "pronunciations.json").read_text(encoding="utf-8"))
        OVERRIDES = {name_key(k): v for k, v in raw.items() if not k.startswith("_")}
    o = OVERRIDES.get(name_key(text))
    if o is not None:
        ipa = o["ipa"] if isinstance(o, dict) else respell(o)
    elif lang == "en":
        return text
    elif lang == "translit":
        ipa = translit(text)
    else:
        ipa = native(text, lang)
        ipa = translit(text) if "(" in ipa else to_tv(ipa, lang)
    return f"[{text}](/{stress_on_vowels(ipa)}/)"


VOWELS = set("aeiouyɑɒɔəɜɪʊʌæɛɐøœɵɯɤɨʉɘɞɶᵻ")


def stress_on_vowels(ipa: str) -> str:
    """Moves each stress mark from the start of its syllable to just before the vowel ("ˈsɑːkʌ" to
    "sˈɑːkʌ"), the way Kokoro learned it: a mark before a consonant makes it say a vowel first
    ("Eshaka", "a Haaland")."""
    out, held = [], ""
    for ch in ipa:
        if ch in "ˈˌ":
            held = ch
        elif held and ch in VOWELS:
            out.append(held + ch)
            held = ""
        else:
            out.append(ch)
    return "".join(out) + held.replace("ˈ", "").replace("ˌ", "")


# ------------------------------------------------------------------ recording

class Recorder:
    def __init__(self, tools: Path):
        from kokoro import KModel, KPipeline
        import torch
        torch.set_num_threads(int(os.environ.get("KOKORO_THREADS", "4")))
        k = tools / "kokoro-82m"
        model = KModel(repo_id="hexgrad/Kokoro-82M", config=str(k / "config.json"), model=str(k / "kokoro-v1_0.pth")).eval()
        self.pipe = KPipeline(lang_code="b", repo_id="hexgrad/Kokoro-82M", model=model)
        self.voices = {role: self.pipe.load_voice(str(k / "voices" / f"{v}.pt")) for role, v in VOICES.items()}
        allowed = json.loads((k / "config.json").read_text(encoding="utf-8"))["vocab"]
        self.allowed = set(allowed)

    def clean(self, text: str) -> str:
        m = re.fullmatch(r"\[(.*)\]\(/(.*)/\)", text)
        if not m:
            return text
        ipa = "".join(ch for ch in m.group(2) if ch in self.allowed)
        return f"[{m.group(1)}](/{ipa}/)"

    def say(self, text: str, role: str, speed: float = 1.0):
        import numpy as np
        chunks = [r.audio.numpy() for r in self.pipe(self.clean(text), voice=self.voices[role], speed=speed) if r.audio is not None]
        return trim(np.concatenate(chunks)) if chunks else None


def trim(audio):
    """Cut the silence before and after, keeping 40 ms either side."""
    import numpy as np
    loud = np.where(np.abs(audio) > 0.02 * max(1e-6, float(np.abs(audio).max())))[0]
    if len(loud) == 0:
        return audio
    pad = int(0.04 * RATE)
    return audio[max(0, loud[0] - pad): loud[-1] + pad]


def save_mp3(audio, path: Path):
    import numpy as np, lameenc
    enc = lameenc.Encoder()
    enc.set_bit_rate(32)
    enc.set_in_sample_rate(RATE)
    enc.set_channels(1)
    enc.set_quality(2)
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16).tobytes()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(enc.encode(pcm) + enc.flush())


def slug(key: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", key.lower()).strip("-")


def phrases(rec: Recorder):
    data = json.loads((HERE / "phrases.json").read_text(encoding="utf-8"))
    manifest = {"version": 1, "lead": {}, "co": {}, "numbers": NUMBERS}
    made = 0
    for role in ("lead", "co"):
        for raw_key, lines in data[role].items():
            excited = raw_key.endswith("!")
            key = raw_key.rstrip("!")
            speed = EXCITED_SPEED if excited else 1.0
            entries = []
            for i, line in enumerate(lines):
                m = re.search(r"\{(name|club|n)\}", line)
                entry = {"slot": m.group(1)} if m else {}
                pieces = {"pre": line[: m.start()].strip(), "post": line[m.end():].strip()} if m else {"whole": line}
                for part, text in pieces.items():
                    if not re.search(r"[A-Za-z]", text):
                        continue
                    rel = f"lines/{role}/{slug(key)}-{i}-{part}.mp3"
                    if not (CLIPS / rel).exists():
                        audio = rec.say(text, role, speed)
                        if audio is None:
                            continue
                        save_mp3(audio, CLIPS / rel)
                        made += 1
                    entry["pre" if part == "whole" else part] = rel
                entries.append(entry)
            manifest[role][key] = entries
    for n, word in enumerate(NUMBERS):
        rel = f"numbers/{n}.mp3"
        if not (CLIPS / rel).exists():
            save_mp3(rec.say(word.capitalize() + ".", "lead"), CLIPS / rel)
            made += 1
    (CLIPS / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"phrases: {made} new clips")
    pack()


def pack():
    """All the phrase and number clips end to end in one file (lines.bin), each one a whole MP3 the game
    cuts out by its place in the file: one download instead of hundreds. The manifest says where each is."""
    manifest = json.loads((CLIPS / "manifest.json").read_text(encoding="utf-8"))
    rels = [f"numbers/{n}.mp3" for n in range(len(manifest["numbers"]))]
    for role in ("lead", "co"):
        for entries in manifest[role].values():
            rels += [e[part] for e in entries for part in ("pre", "post") if part in e]
    blob, parts = bytearray(), {}
    for rel in dict.fromkeys(rels):
        data = (CLIPS / rel).read_bytes()
        parts[rel] = [len(blob), len(data)]
        blob += data
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "lines.bin").write_bytes(bytes(blob))
    manifest["pack"] = {"file": "lines.bin", "parts": parts}
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"packed {len(parts)} clips, {len(blob) // 1024} KB; manifest written")


def names(rec: Recorder, shard: int, shards: int, limit: int):
    data = json.loads((HERE / "build" / "names.json").read_text(encoding="utf-8"))
    todo = [("clubs", e) for e in data["clubs"]] + [("names", e) for e in data["players"]]
    todo = [t for i, t in enumerate(todo) if i % shards == shard][: limit or None]
    made = 0
    for n, (folder, e) in enumerate(todo, 1):
        path = OUT / folder / f"{e['id']}.mp3"
        if path.exists():
            continue
        try:
            audio = rec.say(pronounce(e["text"], e["lang"]) + ".", "lead")
        except Exception as err:  # one bad name must not stop the run
            print(f"  skipped {e['text']!r}: {err}", file=sys.stderr)
            continue
        if audio is not None:
            save_mp3(audio, path)
            made += 1
        if n % 250 == 0:
            print(f"  shard {shard}: {n}/{len(todo)}", flush=True)
    print(f"names shard {shard}/{shards}: {made} new clips")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tools", required=True, type=Path)
    ap.add_argument("what", choices=["phrases", "names", "say", "pack"])
    ap.add_argument("rest", nargs="*")
    ap.add_argument("--shard", default="0/1")
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    if a.what == "say":
        text, lang = a.rest[0], (a.rest[1] if len(a.rest) > 1 else "en")
        print(pronounce(text, lang))
        return
    if a.what == "pack":
        pack()
        return
    rec = Recorder(a.tools)
    if a.what == "phrases":
        phrases(rec)
    else:
        i, n = (int(x) for x in a.shard.split("/"))
        names(rec, i, n, a.limit)


if __name__ == "__main__":
    main()
