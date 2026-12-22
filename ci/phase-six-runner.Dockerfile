# Match the Playwright version in package-lock.json and the Ubuntu CI host.
FROM docker:29.1.5-cli@sha256:931f63d7100eb6734405d92d8bd9f4aa708c587510e5cc673bb9ac196a3d733f AS docker_cli
FROM node:24-trixie-slim@sha256:7f486cabe892bff8fef04c0f7da8dba84a560be3e4e2740b7a86afc57ebec315 AS node_toolchain
FROM node_toolchain AS recovery_tools
ADD --checksum=sha256:63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz /tmp/age.tar.gz
RUN tar -C /tmp -xf /tmp/age.tar.gz age/age age/age-keygen && chmod 755 /tmp/age/age /tmp/age/age-keygen
FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 AS browsers
COPY --from=node_toolchain /usr/local/bin/node /opt/verification-node/bin/node
COPY --from=node_toolchain /usr/local/lib/node_modules/npm /opt/verification-node/lib/node_modules/npm
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /opt/verification-node/bin/npm
ENV PATH=/opt/verification-node/bin:$PATH

FROM browsers AS docker_browsers
COPY --from=docker_cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker_cli /usr/local/libexec/docker/cli-plugins /usr/local/libexec/docker/cli-plugins

FROM docker_browsers AS verification
COPY --from=recovery_tools /tmp/age/age /tmp/age/age-keygen /usr/local/bin/
