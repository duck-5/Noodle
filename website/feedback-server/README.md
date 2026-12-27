# Noodle Website Feedback Server

Lightweight, zero-dependency Node.js microservice that receives `POST /api/feedback` from `website/` and appends validated responses locally to `/data/feedback.jsonl`.

## Features
- Zero external npm dependencies (`node:http`, `node:fs/promises`, `node:crypto`).
- Validates rating (`1–5`), topic tags whitelist, browser enum, and comment length (`<= 1500` chars), stripping control characters.
- Silently ignores bots filling the hidden `website` honeypot field.
- Multi-layer anti-spam & anti-abuse protection:
  - Global cooldown (`FEEDBACK_GLOBAL_COOLDOWN_MS`, default `1000` ms) rejecting multiple reviews per second even across rotating IPs.
  - Per-IP cooldown (`FEEDBACK_IP_COOLDOWN_MS`, default `10000` ms) + sliding window (`FEEDBACK_RATE_LIMIT_MAX` / `FEEDBACK_RATE_LIMIT_WINDOW_MS`, default `5` per `10m`) + global burst cap (`FEEDBACK_GLOBAL_BURST_MAX`).
  - Duplicate non-empty comment suppression (`FEEDBACK_DUPLICATE_WINDOW_MS`, default `5m`).
  - Optional `Origin` allowlist (`FEEDBACK_ALLOWED_ORIGINS`), payload size limits (`8192` bytes + `Content-Length` pre-check), Slowloris HTTP timeouts, write-backlog cap, and max storage quota (`FEEDBACK_MAX_STORAGE_BYTES`, default `20 MiB`).
- Optional read endpoint `GET /api/feedback/list` gated by `Authorization: Bearer <FEEDBACK_ADMIN_TOKEN>` + auth failure throttling (returns `404` when unset).

## Wiring into `ServerPages` Docker + Nginx

1. **`ServerPages/docker-compose.yml`**: Add the service alongside `static-router` on `app-gateway-net`:

```yaml
  noodle-feedback:
    build: ../Noodle/website/feedback-server
    container_name: noodle-feedback
    restart: unless-stopped
    environment:
      PORT: 3080
      DATA_DIR: /data
      # Trust proxy headers ("nginx" or "cloudflare") so rate limits and auth lockouts track real client IPs
      TRUST_PROXY: nginx
      # Optional: set a secret token to read responses over HTTP via /api/feedback/list
      # FEEDBACK_ADMIN_TOKEN: "change-me"
    volumes:
      - ./data/noodle-feedback:/data
    networks:
      - app-gateway-net
```

2. **`ServerPages/nginx.conf`**: Inside the `noodle.mantin.dev` `server { ... }` block, add exact locations **before** the static `location /`:

```nginx
    location = /api/feedback {
        proxy_pass http://noodle-feedback:3080/api/feedback;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header CF-Connecting-IP $http_cf_connecting_ip;
    }

    location = /api/feedback/health {
        proxy_pass http://noodle-feedback:3080/api/feedback/health;
    }

    location = /api/feedback/list {
        proxy_pass http://noodle-feedback:3080/api/feedback/list;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header CF-Connecting-IP $http_cf_connecting_ip;
        proxy_set_header Authorization $http_authorization;
    }
```

Responses are persisted as newline-delimited JSON in `./data/noodle-feedback/feedback.jsonl` on the host.
