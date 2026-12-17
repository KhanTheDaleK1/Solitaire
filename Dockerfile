# Stage 1: Build application
FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: Runtime (Node API + Nginx frontend reverse proxy)
FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js ./
COPY --from=builder /app/dist ./dist
COPY nginx-main.conf /etc/nginx/nginx.conf

RUN apk add --no-cache nginx \
 && mkdir -p /app/data /tmp \
 && chown -R node:node /app

ENV NODE_ENV=production \
    HOST=127.0.0.1 \
    PORT=3333

USER node

EXPOSE 80

CMD ["sh", "-c", "node server.js & exec nginx -g 'daemon off;'"]
