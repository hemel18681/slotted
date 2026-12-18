# Build from the repository root:
#   docker build -f apps/web/Dockerfile --build-arg API_ORIGIN=http://api:3001 -t slotted-web .
# The /api proxy target is fixed at build time, so pass the API's address here.
FROM node:22-slim AS build
WORKDIR /app
ARG API_ORIGIN=http://localhost:3001
ARG NEXT_PUBLIC_DEMO_HINT=false
ENV API_ORIGIN=$API_ORIGIN NEXT_PUBLIC_DEMO_HINT=$NEXT_PUBLIC_DEMO_HINT NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/web --include-workspace-root=false
COPY apps/web apps/web
RUN npm run build --workspace apps/web

FROM node:22-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
