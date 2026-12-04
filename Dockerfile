# Stage 1: Build TypeScript check + Vite frontend bundle
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src
COPY server ./server

RUN npm run build

# Stage 2: Production runtime (Node.js + Sharp + Python HF Kontext runner)
FROM node:22-bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    libgl1 \
    libglib2.0-0 \
    python3 \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-hf.txt ./
RUN python3 -m venv /opt/hf-venv \
    && /opt/hf-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/hf-venv/bin/pip install --no-cache-dir -r requirements-hf.txt

COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
    && npm install --no-save tsx

COPY --from=builder /app/dist ./dist
COPY server/*.ts server/*.d.ts server/*.py ./server/
COPY server/db ./server/db

RUN mkdir -p /app/data

ENV NODE_ENV=production \
    PORT=3000 \
    URL_BASE= \
    PUBLIC_BASE_URL= \
    DATA_DIR=/app/data \
    DB_DRIVER=sqlite \
    PYTHON_BIN=/opt/hf-venv/bin/python

EXPOSE 3000

VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/healthz" || exit 1

CMD ["npx", "tsx", "server/index.ts"]
