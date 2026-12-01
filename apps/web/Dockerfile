# RD-Sun web (storefront + admin) — Next.js standalone build
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile --filter web...

FROM deps AS build
COPY apps/web apps/web
ARG NEXT_PUBLIC_APP_URL=https://rdsun.example
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL NEXT_STANDALONE=1
RUN pnpm --filter web build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 rdsun
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=rdsun:rdsun /repo/apps/web/.next/standalone ./
COPY --from=build --chown=rdsun:rdsun /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=rdsun:rdsun /repo/apps/web/public ./apps/web/public
USER rdsun
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "apps/web/server.js"]
