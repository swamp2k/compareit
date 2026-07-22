# Playwright's own image already carries Chromium and every system library it
# needs — installing browsers into a plain node image is a long, fragile build.
FROM mcr.microsoft.com/playwright:v1.56.0-noble

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY server.js ./

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

# Playwright's image ships a non-root `pwuser`; Chromium runs with --no-sandbox.
USER pwuser

CMD ["node", "server.js"]
