# syntax=docker/dockerfile:1
FROM node:24-trixie-slim@sha256:7f486cabe892bff8fef04c0f7da8dba84a560be3e4e2740b7a86afc57ebec315 AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json .npmrc ./
COPY feedbackland-react/package.json ./feedbackland-react/package.json
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY . .
ARG SOURCE_COMMIT
RUN mkdir -p public
RUN --network=none npm run build
# Keep the standalone server, static assets and their identity in a single
# snapshot. A same-commit rebuild generates a new nonce and Server Action keys.
RUN rm -rf .next/standalone/node_modules/sharp .next/standalone/node_modules/@img \
    && test ! -e .next/standalone/node_modules/sharp \
    && test ! -e .next/standalone/node_modules/@img \
    && cp lib/build-identity.json LICENSE .next/standalone/ \
    && mkdir -p .next/standalone/.next/static .next/standalone/public \
    && cp -a .next/static/. .next/standalone/.next/static/ \
    && cp -a public/. .next/standalone/public/ \
    && test "$(cat .next/standalone/.next/BUILD_ID)" = "$(node -p "require('./lib/build-identity.json').artifactId")"

FROM node:24-trixie-slim@sha256:7f486cabe892bff8fef04c0f7da8dba84a560be3e4e2740b7a86afc57ebec315 AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 KEEP_ALIVE_TIMEOUT=65000
COPY --from=build /app/.next/standalone ./
USER node
EXPOSE 3000
ENTRYPOINT []
CMD ["node", "server.js"]
