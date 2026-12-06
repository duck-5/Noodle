FROM node:22-alpine

WORKDIR /app

COPY server.mjs ./server.mjs

RUN mkdir -p /data && chown -R node:node /data /app

USER node

ENV HOST=0.0.0.0
ENV PORT=3080
ENV DATA_DIR=/data

EXPOSE 3080
VOLUME ["/data"]

CMD ["node", "server.mjs"]
