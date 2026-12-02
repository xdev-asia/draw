# xdev-draw hub: the built UI plus the Node server in hub mode (XDRAW_MODE=hub).
# The AI runs on an agent machine that dials in (server/agent.ts), so no CLI is installed here.

FROM node:24-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --legacy-peer-deps
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
# The build has no .git: the build number and commit come in as arguments (vite.config.ts buildInfo).
ARG XDRAW_BUILD=
ARG XDRAW_COMMIT=
RUN XDRAW_BUILD=$XDRAW_BUILD XDRAW_COMMIT=$XDRAW_COMMIT npx vite build

# The local edition people install on their own machine (install.ps1 / install.sh): same UI and server,
# run in local mode with the CLIs they are signed in to.
FROM node:24-alpine AS bundle
WORKDIR /bundle/app
COPY --from=web /src/dist ./dist
COPY server ./server
COPY skills ./skills
RUN echo '{"type":"module","private":true,"name":"xdev-draw-local"}' > package.json \
 && npm install --no-audit --no-fund ws@8.23.1 \
 && npm cache clean --force \
 && mkdir -p /bundle/out \
 && tar -czf /bundle/out/xdev-draw-local.tar.gz -C /bundle/app .

# Run flow's voices (server/tts.ts): Piper and the Vietnamese and English voices, checked against their
# digests and tried once here. Piper's Linux build needs glibc, hence Debian rather than Alpine below.
FROM node:24-bookworm-slim AS tts
WORKDIR /src
COPY server/tts.ts server/tts-voices.json ./server/
RUN XDRAW_TTS_DIR=/opt/tts node --disable-warning=ExperimentalWarning server/tts.ts --prefetch vi_VN-vais1000-medium en_US-lessac-medium

FROM node:24-bookworm-slim
WORKDIR /app
# XDRAW_TTS_DIR (writable, an emptyDir in k8s) takes the voices downloaded later; the built-in ones stay read-only.
ENV NODE_ENV=production XDRAW_MODE=hub XDRAW_PORT=8080 XDRAW_TTS_BUILTIN=/app/tts XDRAW_TTS_DIR=/tts
# The server's only runtime dependency. Node 24 runs the .ts files with its built-in type stripping.
RUN echo '{"type":"module","private":true}' > package.json \
 && npm install --no-audit --no-fund ws@8.23.1 \
 && npm cache clean --force
COPY server ./server
COPY skills ./skills
COPY --from=web /src/dist ./dist
COPY deploy/install ./install-files
COPY --from=bundle /bundle/out/xdev-draw-local.tar.gz ./install-files/download/
COPY --from=tts /opt/tts ./tts
RUN mkdir -p /tts && chown node:node /tts
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.ts"]
