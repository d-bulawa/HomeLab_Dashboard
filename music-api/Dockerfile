# Mace Music file backend. Debian (glibc) instead of Alpine: onnxruntime-node, which Whisper
# (AI Sync) needs, has no musl build. The code itself is mounted read-only from the repo
# (./music-api → /srv/music-api, the shared model modules → /srv/tools/music-player/js/model),
# so a code change needs no rebuild; only the packages live in the image (/srv/node_modules).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
WORKDIR /srv/music-api
CMD ["node", "server.mjs"]
