FROM node:20-slim

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

ENV NODE_ENV=production
ENV DB_PATH=/app/data/pipeline.db
RUN mkdir -p /app/data

# Render/Railway inject PORT at runtime; src/config.ts reads it with a
# fallback for local use.
EXPOSE 3000

CMD ["node", "dist/src/index.js"]
