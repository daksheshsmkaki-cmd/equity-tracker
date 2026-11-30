# Multi-target image: the Next.js app (default) and the isolated workbook calculation worker.
#   docker build -t equity-tracker .                       → web app on :3000
#   docker build --target worker -t equity-tracker-worker . → workbook worker on :8787
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-slim AS worker
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY lib ./lib
COPY workers ./workers
RUN useradd --system --uid 1001 worker && mkdir -p /tmp/work && chown worker /tmp/work
USER worker
EXPOSE 8787
# Resource limits are enforced by the orchestrator (see docker-compose.yml) plus the handler's 20 s timeout and 36 MB body limit.
CMD ["node", "--max-old-space-size=768", "node_modules/tsx/dist/cli.mjs", "workers/workbook-calculation/server.ts"]

FROM node:22-slim AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/fixtures ./fixtures
COPY --from=deps /app/node_modules ./node_modules
COPY package.json next.config.ts ./
RUN useradd --system --uid 1001 app
USER app
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
