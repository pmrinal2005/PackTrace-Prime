# PackTrace Prime — single multi-service image for Condense (ignored by Vercel).
# The same image runs all 5 apps; `SERVICE_NAME` selects which one:
#   producer | kinematics | custody | attribution | sinkbridge
# Build context = repo root. Only /services is compiled; the Next.js app is never copied in.

# ---- build stage ----
FROM node:20-alpine AS build
WORKDIR /build
COPY services/package.json services/package-lock.json* ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund
COPY services/tsconfig.json ./
COPY services/src ./src
RUN npm run build && npm prune --omit=dev

# ---- runtime stage ----
FROM node:20-alpine
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build /build/node_modules ./node_modules
COPY --from=build /build/dist ./dist
COPY services/package.json ./package.json
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
