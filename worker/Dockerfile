FROM node:20-bookworm

# Install Chromium dependencies for Debian based Node image
RUN apt-get update \
    && apt-get install -y wget gnupg \
    && apt-get install -y fonts-ipafont-gothic fonts-wqy-zenhei fonts-thai-tlwg fonts-kacst fonts-freefont-ttf libxss1 libnss3 libatk-bridge2.0-0 libgtk-3-0 libasound2 libdrm2 libgbm1 \
    --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy shared types
COPY shared shared

# Setup worker
WORKDIR /app/worker
COPY worker/package.json worker/package-lock.json* ./
# Download Chromium explicitly for Puppeteer
RUN npm install
RUN npx puppeteer browsers install chrome

COPY worker/tsconfig.json ./
COPY worker/src ./src

# Build TS
RUN npm run build

# To ensure Puppeteer downloads Chrome if not locally cached, or uses the downloaded one
CMD ["npm", "start"]
