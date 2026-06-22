# Publish PanDavOffice As A Web App

Use this when you want a public link/domain for friends.

## What You Need

- A VPS/server with Docker
- A domain name
- Deepgram API key
- Optional: Cloudflare for DNS

## Fast VPS Setup

On the server:

```bash
apt update
apt install -y docker.io docker-compose-plugin unzip
systemctl enable --now docker
```

Upload `PanDavOffice-Web-Deploy.zip`, then:

```bash
unzip PanDavOffice-Web-Deploy.zip
cd speech-transcript-web
cp .env.example .env
nano .env
docker compose up -d --build
```

Open:

```text
http://YOUR_SERVER_IP:8787
```

## Domain

Point your domain DNS A record to the VPS IP.

For HTTPS, use Caddy or Nginx Proxy Manager. Example Caddyfile:

```text
yourdomain.com {
  reverse_proxy localhost:8787
}
```

## Deepgram

Put the key only in `.env` on the server:

```env
DEEPGRAM_API_KEY=your_key_here
```

In the web app, choose:

```text
Subtitle Engine = Deepgram Cloud - faster
```

## Warning

If you give the public link to many people, your Deepgram key will spend money.
Add login/limits before sharing widely.
