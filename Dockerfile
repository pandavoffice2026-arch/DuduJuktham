FROM node:22-bookworm

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv python3-pip \
  && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN python3 -m venv /opt/pandavoffice-venv \
  && /opt/pandavoffice-venv/bin/pip install --no-cache-dir -r requirements.txt

COPY . .

ENV PORT=8787
ENV PYTHON_PATH=/opt/pandavoffice-venv/bin/python
ENV FFMPEG_PATH=ffmpeg
ENV FFPROBE_PATH=ffprobe
ENV WHISPER_CACHE=/app/local-data/hf-cache

EXPOSE 8787

CMD ["node", "server.js"]
