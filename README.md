# PanDavOffice

AI subtitle, translate, TTS voice, and video dubbing web tool.

## Features

- Upload video
- Create subtitles/transcript from video audio
- Translate subtitles
- Generate AI voice
- Timeline voice clips
- Export final dubbed video
- Export SRT/TXT/VTT/voice audio

## Run Locally On Windows

Open:

```text
START_HERE.ps1
```

Then open:

```text
http://127.0.0.1:8787
```

## Deploy As Web App

See:

```text
README_DEPLOY.md
PUBLISH_NOW.md
```

## Deepgram

Deepgram is optional. It is used for faster cloud subtitle/transcript.

Create `.env` on your server and set:

```env
DEEPGRAM_API_KEY=your_key_here
```

Do not commit `.env` or API keys to GitHub.
