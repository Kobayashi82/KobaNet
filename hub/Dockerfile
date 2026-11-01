# The hub has no dependencies: Node runs the TypeScript as it is (type stripping).
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY src ./src
COPY public ./public
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.ts"]
