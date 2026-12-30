# Must match the playwright version in pnpm-lock.yaml, or its Chromium build will be missing
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/worker/package.json ./apps/worker/

RUN pnpm install --filter @tracer/worker... --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/worker ./apps/worker

RUN pnpm --filter @tracer/shared build && pnpm --filter @tracer/worker build

ENV NODE_ENV=production
EXPOSE 9090

CMD ["node", "apps/worker/dist/index.js"]
