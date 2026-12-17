FROM node:24-alpine
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --prod --frozen-lockfile
COPY server.mjs ./
ENV PORT=4021
EXPOSE 4021
CMD ["node", "server.mjs"]
