import asyncio
import json
import os
import sys

import edge_tts

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


VOICE_MAP = {
    "DUDU": "km-KH-PisethNeural",
    "JJ-DUDU": "km-KH-SreymomNeural",
    "km-KH-Piseth": "km-KH-PisethNeural",
    "km-KH-Sreymom": "km-KH-SreymomNeural",
    "en-US-Jenny": "en-US-JennyNeural",
    "en-US-Guy": "en-US-GuyNeural",
    "ja-JP-Nanami": "ja-JP-NanamiNeural",
    "ja-JP-Keita": "ja-JP-KeitaNeural",
}


async def synthesize(input_json, output_dir):
    with open(input_json, "r", encoding="utf-8") as handle:
        payload = json.load(handle)

    rows = payload.get("rows", [])
    semaphore = asyncio.Semaphore(2)

    errors = []

    async def synthesize_row(position, row):
        index = int(row.get("index") or position)
        text = (row.get("translated") or row.get("text") or "").strip()
        if not text:
            return None
        voice = VOICE_MAP.get(row.get("voice"), row.get("voice") or "km-KH-PisethNeural")
        filename = f"voice-{index:04d}.mp3"
        path = os.path.join(output_dir, filename)
        try:
            async with semaphore:
                communicate = edge_tts.Communicate(text, voice)
                await communicate.save(path)
        except Exception as exc:
            errors.append(f"row {index}: {exc}")
            return None
        return {"index": index, "fileId": filename, "url": f"/media/{filename}", "voice": voice}

    tasks = [synthesize_row(index, row) for index, row in enumerate(rows, start=1)]
    outputs = [output for output in await asyncio.gather(*tasks) if output]
    outputs.sort(key=lambda output: output["index"])

    ok = bool(outputs)
    result = {"ok": ok, "outputs": outputs, "errors": errors}
    if not ok:
        result["error"] = "; ".join(errors[:3]) or "No TTS audio was generated."
    sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode("utf-8"))


def main():
    if len(sys.argv) < 3:
        raise SystemExit("Usage: tts.py <input.json> <output_dir>")
    asyncio.run(synthesize(sys.argv[1], sys.argv[2]))


if __name__ == "__main__":
    main()
