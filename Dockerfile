FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM rust:1-slim AS server
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates crates
RUN cargo build --release --locked --bin lan-xuan

FROM debian:stable-slim
RUN useradd --system lanxuan
COPY --from=server /app/target/release/lan-xuan /usr/local/bin/lan-xuan
COPY --from=web /web/dist /srv/web
ENV WEB_DIR=/srv/web PORT=8080
USER lanxuan
EXPOSE 8080
CMD ["lan-xuan"]
