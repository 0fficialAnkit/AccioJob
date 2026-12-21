FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
COPY client/package*.json ./client/
RUN npm ci && npm --prefix client ci
COPY . .
RUN npm run build
EXPOSE 3001
CMD ["npm", "start"]
