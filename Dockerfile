# Stage 1: Build frontend & backend
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm install

COPY server ./server
COPY web ./web
RUN npm run build

# Stage 2: Production runtime with FFmpeg
FROM node:20-alpine AS runner
RUN apk add --no-cache ffmpeg

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8888
ENV DATA_DIR=/app/data
ENV HLS_DIR=/tmp/headend-hls

COPY server/package.json ./server/package.json
RUN cd server && npm install --omit=dev

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/web/dist ./web/dist
COPY monitoring ./monitoring
COPY scripts ./scripts

RUN mkdir -p /app/data /app/vod-media /tmp/headend-hls
EXPOSE 8888

CMD ["node", "server/dist/index.js"]
