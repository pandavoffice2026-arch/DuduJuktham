# PanDavOffice Web Deploy

PanDavOffice can run in two modes:

- **Local Whisper**: free, runs on the server CPU, slower.
- **Deepgram Cloud**: faster subtitle/transcript, needs `DEEPGRAM_API_KEY`, costs by audio/video minutes.

## Do Not Commit Secrets

Never put `DEEPGRAM_API_KEY` in `index.html`, `app.js`, GitHub, or screenshots.
Put it only in server environment variables.

## Run With Docker

```bash
docker build -t pandavoffice .
docker run -p 8787:8787 --env-file .env pandavoffice
```

Open:

```text
http://localhost:8787
```

## Environment

Copy `.env.example` to `.env` on the server:

```bash
cp .env.example .env
```

Set:

```env
DEEPGRAM_API_KEY=your_deepgram_key_here
```

If you do not set `DEEPGRAM_API_KEY`, use `Subtitle Engine = Local Whisper`.
If the key is set, use `Subtitle Engine = Deepgram Cloud`.

## Deploy To A VPS

1. Buy a VPS with at least 2 CPU / 4GB RAM. 4 CPU / 8GB RAM is better.
2. Install Docker.
3. Upload this folder to the server.
4. Create `.env` with the Deepgram key.
5. Run Docker.
6. Point your domain to the VPS IP.
7. Put Nginx/Caddy in front for HTTPS.

## Important Costs

Domain only gives a public address. The real work needs a server and API.

- VPS: usually about `$12-$24/month` for a small public tool.
- Deepgram subtitle: about `$0.0058/minute`.
- 1 movie, 2 hours: about `$0.70` for subtitle.
- 20 movies, 2 hours each: about `$13.92` for subtitle.

Translation and TTS may cost more if you switch them to paid APIs later.

## Safety For Public Use

If you share the public link, add login and usage limits before giving it to many people.
Otherwise your Deepgram key can spend money when users upload many videos.
