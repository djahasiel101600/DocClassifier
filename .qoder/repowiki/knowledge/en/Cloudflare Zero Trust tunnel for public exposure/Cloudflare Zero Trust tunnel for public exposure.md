---
kind: external_dependency
name: Cloudflare Zero Trust tunnel for public exposure
slug: cloudflare-zero-trust
category: external_dependency
category_hints:
    - client_constraint
scope:
    - '**'
---

### Cloudflare Zero Trust

- **Identity**: Cloudflare Zero Trust (public hostname pointing at `http://docclassifier:3000`).
- **Role**: The only way the app is exposed publicly; neither service publishes a host port — Node reaches the engine at `http://docclassifier-engine:8100` internally, and the engine has no public hostname.
- **Integration point**: `compose.yaml` declares an `external: true` network named `office-network` (overridable via `DOCKER_NETWORK`) that the Cloudflare tunnel container already joins.
- **Durable usage model**: Deployments must create the shared network before running `docker compose up -d --build`. Plain LAN access is possible by adding `ports: ["3000:3000"]` to the `docclassifier` service instead of using the tunnel.