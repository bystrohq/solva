# Solva cloud API — Hono + Supabase. Build desde la raíz del monorepo:
#   docker build -f apps/cloud/Dockerfile -t solva-cloud .
#   docker run --rm -p 3457:3457 --env-file .env.cloud solva-cloud
FROM node:22-slim

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3457

RUN corepack enable && corepack prepare pnpm@10.17.1 --activate

WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/cloud/package.json apps/cloud/
RUN pnpm install --filter @solva/cloud... --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/cloud apps/cloud

RUN pnpm --filter @solva/shared build && pnpm --filter @solva/cloud build

EXPOSE 3457
CMD ["node", "apps/cloud/dist/index.js"]
