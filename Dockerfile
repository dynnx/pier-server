FROM node:24-trixie-slim AS packages
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts

FROM node:24-trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=packages /app/node_modules ./node_modules
COPY package.json LICENSE THIRD-PARTY-NOTICES.txt ./
COPY src ./src
COPY pages ./pages
COPY web ./web
# Made here so new volumes belong to the user below. /files is for recordings, saved files and torrents.
RUN mkdir /data /files && chown node:node /data /files && chmod 700 /data /files
ENV NODE_ENV=production HARBOR_DATA=/data HARBOR_FILES=/files HARBOR_PORT=8787 HARBOR_IN_CONTAINER=1
USER node
VOLUME /data /files
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "src/health.js"]
CMD ["node", "src/main.js"]
