FROM node:20-alpine

WORKDIR /app

# Copy package files and install dependencies
COPY package*.json ./
RUN npm ci --only=production

# Copy remaining codebase
COPY . .

# Start the application
CMD ["node", "src/index.js"]
