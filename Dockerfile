# syntax=docker/dockerfile:1.29

FROM node:26-trixie-slim AS builder

WORKDIR /build
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

COPY tsconfig.json vite.config.ts index.html ./
# The pinned contract (api/) is part of the build context because contract
# tests import it (e.g. src/api/errors.test.ts derives the Error.code enum
# from api/openapi.json); tsc --noEmit must resolve it. Builder stage only —
# the final image ships just dist/.
COPY api ./api
COPY src ./src
RUN npm run build

FROM nginx:trixie

ARG BUILD_NUMBER=local
ARG CACHEBUST=1
LABEL org.opencontainers.image.version="${BUILD_NUMBER}"

RUN echo "cachebust=${CACHEBUST}" && apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*

RUN rm -f /etc/nginx/conf.d/default.conf

COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=builder /build/dist /usr/share/nginx/html

EXPOSE 8080
