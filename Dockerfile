# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.25.1
COPY . .
RUN pnpm install --frozen-lockfile && pnpm api:build && pnpm build

FROM node:24-bookworm-slim AS api
ENV NODE_ENV=production PORT=3001
WORKDIR /app/apps/api
COPY --from=build --chown=node:node /app/apps/api/package.json /app/apps/api/package.json
COPY --from=build --chown=node:node /app/node_modules /app/node_modules
COPY --from=build --chown=node:node /app/apps/api/node_modules /app/apps/api/node_modules
COPY --from=build --chown=node:node /app/apps/api/dist /app/apps/api/dist
COPY --from=build --chown=node:node /app/apps/api/dist-cli /app/apps/api/dist-cli
COPY --from=build --chown=node:node /app/docs/merit-openapi.json /app/docs/merit-openapi.json
USER node
EXPOSE 3001
CMD ["node", "dist/server.js"]

FROM caddy:2 AS web
COPY --from=build /app/apps/web/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
