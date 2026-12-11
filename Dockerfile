FROM oven/bun:1.2-alpine AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

FROM oven/bun:1.2-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
ENV VAULT_DIR=/data/vault
ENV DIST_DIR=/app/dist

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY --from=builder /app/dist ./dist
COPY server ./server

RUN mkdir -p /data/vault
VOLUME ["/data/vault"]
EXPOSE 8080

CMD ["bun", "server/index.ts"]
