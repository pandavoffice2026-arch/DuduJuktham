import json
import os
import sys

from faster_whisper import WhisperModel

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


def main():
    if len(sys.argv) < 3:
        raise SystemExit("Usage: transcribe.py <audio_or_video> <model> [language] [speed_mode]")

    media_path = sys.argv[1]
    model_name = sys.argv[2] or "tiny"
    language = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None
    speed_mode = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] else "draft"

    model = WhisperModel(
        model_name,
        device="cpu",
        compute_type="int8",
        download_root=os.environ.get("WHISPER_CACHE"),
    )
    transcribe_options = {
        "language": language,
        "vad_filter": True,
        "beam_size": 1,
        "best_of": 1,
        "condition_on_previous_text": False,
    }
    if speed_mode != "draft":
        transcribe_options["beam_size"] = 3
        transcribe_options["condition_on_previous_text"] = True

    segments, info = model.transcribe(media_path, **transcribe_options)

    rows = []
    for segment in segments:
        rows.append(
            {
                "start": segment.start,
                "end": segment.end,
                "text": segment.text.strip(),
            }
        )

    output = {
        "ok": True,
        "language": info.language,
        "languageProbability": info.language_probability,
        "segments": rows,
    }
    sys.stdout.buffer.write(json.dumps(output, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    main()
