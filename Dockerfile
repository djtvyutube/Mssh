# Stage 1: Build TypeScript source
FROM node:22-alpine AS builder

WORKDIR /build

COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --no-fund --no-audit

COPY src ./src
RUN npm run build

# Stage 2: Minimal runtime with OpenSSH client
FROM node:22-alpine AS runtime

RUN apk add --no-cache openssh-client git ca-certificates tzdata

WORKDIR /app

COPY --from=builder /build/dist ./dist
COPY bin ./bin
COPY package.json ./package.json
COPY docker/entrypoint.sh /usr/local/bin/mssh-entrypoint.sh

RUN sed -i 's/\r$//' /app/bin/mssh /app/bin/mssh.js /usr/local/bin/mssh-entrypoint.sh \
    && chmod +x /app/bin/mssh /app/bin/mssh.js /usr/local/bin/mssh-entrypoint.sh \
    && ln -sf /app/bin/mssh /usr/local/bin/mssh \
    && mkdir -p /root/.mssh /root/.ssh \
    && chmod 700 /root/.mssh /root/.ssh

ENV MSSH_DOCKER=1 \
    TERM=xterm-256color \
    COLORTERM=truecolor

ENTRYPOINT ["/usr/local/bin/mssh-entrypoint.sh"]
