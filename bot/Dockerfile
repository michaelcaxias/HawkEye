FROM node:20-alpine

WORKDIR /app

# Copy shared types
COPY shared /shared

# Setup bot
WORKDIR /app/bot
COPY bot/package.json bot/package-lock.json* ./
RUN npm install

COPY bot/tsconfig.json ./
COPY bot/src ./src

# Build TS
RUN npm run build

CMD ["npm", "start"]
