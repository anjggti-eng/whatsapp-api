FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# Dependencies
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/server/package.json apps/server/
COPY packages/types/package.json packages/types/
COPY packages/whatsapp/package.json packages/whatsapp/
RUN pnpm install --frozen-lockfile

# Build
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=deps /app/packages/types/node_modules ./packages/types/node_modules
COPY --from=deps /app/packages/whatsapp/node_modules ./packages/whatsapp/node_modules
COPY tsconfig.base.json ./
COPY apps/server apps/server
COPY packages/types packages/types
COPY packages/whatsapp packages/whatsapp
RUN pnpm --filter @wa/server build

# Runtime
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 appuser

COPY --from=builder /app/apps/server/dist ./dist
COPY --from=builder /app/apps/server/package.json ./
COPY --from=builder /app/packages/types/dist ./node_modules/@wa/types/dist
COPY --from=builder /app/packages/whatsapp/dist ./node_modules/@wa/whatsapp/dist
COPY --from=deps /app/node_modules ./node_modules

USER appuser
EXPOSE 3000

CMD ["node", "dist/main.js"]
