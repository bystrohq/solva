# Solva API — imagen reproducible para demo/deploy HTTPS.
# Build desde la raíz del monorepo:
#   docker build -f apps/server/Dockerfile -t solva-server .
# Run:
#   docker run --rm -p 3456:3456 --env-file .env -e HOST=0.0.0.0 \
#     -e PUBLIC_BASE_URL=https://api.example.com -v solva-data:/data solva-server
FROM node:22-slim

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3456 \
    DATABASE_PATH=/data/solva.db \
    CROPS_DIR=/data/crops

RUN corepack enable && corepack prepare pnpm@10.17.1 --activate

WORKDIR /app

# Install only the server workspace (shared is its only workspace dependency).
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
RUN pnpm install --filter @solva/server... --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server

RUN pnpm --filter @solva/shared build && pnpm --filter @solva/server build

# SQLite database + crops must survive restarts: mount a volume on /data.
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 3456

CMD ["node", "apps/server/dist/index.js"]
