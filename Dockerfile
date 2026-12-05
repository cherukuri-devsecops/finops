# Two images are built from this file: "nginx" (the entry point) and "app".

# ---- build: bundles and minifies the web interface into /build/dist ----
FROM node:26-alpine AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts ./scripts
COPY shared ./shared
COPY public ./public
RUN npm run build

# ---- nginx: serves dist and forwards /api to the app ----
FROM docker.io/nginxinc/nginx-unprivileged:stable-alpine AS nginx
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /build/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/nginx-health || exit 1

# ---- app: the Node.js server (last stage, so a plain "docker build ." gives the app) ----
FROM node:26-alpine AS app

WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/app/data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional && npm cache clean --force

COPY server ./server
COPY shared ./shared

RUN mkdir -p data && chown node:node data
USER node

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/api/state || exit 1

CMD ["node", "server/index.js"]
