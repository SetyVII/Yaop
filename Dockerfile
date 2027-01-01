# syntax=docker/dockerfile:1
# Builds yaop-server + the static web client in one image (served at http://localhost:8765).
# Set YAOP_SERVE_WEB="" at runtime to disable the bundled web UI (e.g. on a public server).

FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS web-builder
WORKDIR /src/web
RUN corepack enable && corepack prepare pnpm@12 --activate
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY spec/fixtures /src/spec/fixtures
COPY web/ ./
RUN pnpm build

FROM --platform=$BUILDPLATFORM golang:1.24-bookworm AS server-builder
ARG TARGETOS=linux
ARG TARGETARCH
RUN if [ "$TARGETARCH" = "arm64" ] && [ "$(dpkg --print-architecture)" != "arm64" ]; then \
      apt-get update && apt-get install -y --no-install-recommends gcc-aarch64-linux-gnu libc6-dev-arm64-cross && rm -rf /var/lib/apt/lists/*; \
    fi
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN --mount=type=cache,target=/root/.cache/go-build \
    if [ "$TARGETARCH" = "arm64" ] && [ "$(dpkg --print-architecture)" != "arm64" ]; then \
      export CC=aarch64-linux-gnu-gcc; \
    fi; \
    CGO_ENABLED=1 GOOS="${TARGETOS}" GOARCH="${TARGETARCH}" \
    go build -trimpath -ldflags="-s -w" -o /yaop-server ./cmd/yaop-server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates qrencode && rm -rf /var/lib/apt/lists/*

COPY --from=server-builder /yaop-server /app/yaop-server
COPY --from=web-builder /src/web/dist /app/web
RUN mkdir -p /data/yaop && chown -R 1000:1000 /data /app
USER 1000:1000

ENV YAOP_LISTEN=0.0.0.0:8765 \
    YAOP_DATA_DIR=/data/yaop \
    YAOP_SERVE_WEB=/app/web

EXPOSE 8765

HEALTHCHECK --interval=20s --timeout=5s --start-period=10s CMD ["/app/yaop-server", "-healthcheck"]

ENTRYPOINT ["/app/yaop-server"]
