# Small official Node image
FROM node:22-alpine

WORKDIR /app

# Copy the package files first, so Docker reuses the cached
# npm install layer when only your code changes
COPY package*.json ./
RUN npm ci --omit=dev

# Now copy the app itself (server.js and public/)
COPY . .

# Run as the built-in non-root user
USER node

EXPOSE 3000
CMD ["node", "server.js"]