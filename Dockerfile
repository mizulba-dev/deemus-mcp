FROM node:26.15.1-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build

FROM node:26.15.1-alpine AS prod

# tini で Node に SIGTERM を転送する
RUN apk add --no-cache tini

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

COPY --from=build --chown=node:node /app/dist ./dist

USER node

EXPOSE 3000

ARG GIT_SHA
ENV APP_VERSION=${GIT_SHA}
LABEL org.opencontainers.image.source="https://github.com/mizulba-dev/deemus-mcp"

HEALTHCHECK --interval=5s --timeout=3s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/healthz" || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/http.js"]
