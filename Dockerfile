FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

# Install FFmpeg, Chromium runtime libs, and CJK/Latin fonts for crisp Chinese + English video rendering
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    fonts-liberation \
    fonts-noto-cjk \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libglib2.0-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json tsconfig.base.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/remotion/package.json packages/remotion/
COPY packages/mcp-stdio/package.json packages/mcp-stdio/
COPY packages/render-worker/package.json packages/render-worker/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN npm install

# Copy full source and build all workspaces
COPY packages ./packages
COPY apps ./apps

RUN npm run build

# Pre-install Remotion headless Chrome into image so first render starts immediately
RUN npx --workspace=@studio/server remotion browser ensure || true

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATA_DIR=/data
ENV RENDER_CONCURRENCY=1
ENV REMOTION_CONCURRENCY=2

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/health || exit 1

CMD ["node", "apps/server/dist/index.js"]
