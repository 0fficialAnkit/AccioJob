FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
COPY client/package*.json ./client/
RUN npm ci && npm --prefix client ci
COPY . .
RUN npm run build
EXPOSE 10000
CMD ["node", "dist/server/src/index.js"]
