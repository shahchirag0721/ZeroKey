FROM mcr.microsoft.com/devcontainers/base:ubuntu-24.04

USER root
# Package services are created only by the disposable fixture launchers.
RUN printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d \
    && chmod 0755 /usr/sbin/policy-rc.d \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        build-essential ca-certificates clang curl libcap2-bin llvm lld openssl pkg-config \
        postgresql-16 redis-server python3 xz-utils \
    && rm -rf /var/lib/apt/lists/*
USER vscode
