FROM node:22-slim AS base
WORKDIR /app

# Install dependencies
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN npm ci --workspace=@twiggy/shared --workspace=@twiggy/api

# Copy source and dataset
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY data/twiggy_genie_v1 data/twiggy_genie_v1

# Build shared + Prisma + API
RUN npm run build:shared && npm run build:api

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["sh", "-c", "npm run db:push --workspace=@twiggy/api -- --skip-generate && npm run db:seed && node apps/api/dist/index.js"]
