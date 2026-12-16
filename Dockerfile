# Build the CLI local edition: bundles the server and UI into a deployable production package.
FROM node:24-bookworm-slim AS build

RUN npm install --global pnpm@12.6.0

WORKDIR /app
COPY . .
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --ignore-scripts --store-dir=/pnpm/store
RUN pnpm build:cli
RUN pnpm --filter @basketikun/infinite-canvas deploy --prod /out

# Runtime image: runs the CLI local edition server; data lives in /data, bound to localhost by default in Compose.
FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /out /app
RUN mkdir -p /data && chown -R node:node /app /data
USER node
VOLUME ["/data"]
EXPOSE 17371
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD node -e "fetch('http://127.0.0.1:17371/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["node", "/app/dist/index.js"]
CMD ["serve", "--data-dir", "/data", "--port", "17371", "--host", "0.0.0.0"]
