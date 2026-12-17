# Security

Moa is a local-first developer preview. Practice mode does not send the conversation to a server. Device error records stay on the device. The app does not ship with an external error-reporting endpoint, and that behavior should stay off unless a developer turns a local integration on themselves.

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/namtoppro/moa/security/advisories/new) for this repository.

Do not open a public issue for a vulnerability. Do not include real conversations, exported vaults, gateway keys, signing files, or other secrets in the report. A synthetic request and the version you ran (`0.1.0-preview.1` or a commit SHA) are enough.

If private reporting is unavailable on the repository, contact a maintainer privately and wait for acknowledgement before discussing the details in public.

## Scope

In scope: the web preview, the local gateway client, storage of the personal vault, and the Android and iOS shells in this repository.

Out of scope: a gateway, model, or third-party service you run yourself, and anything that requires a provider account this preview does not ship.

The loopback gateway is off unless `MOA_PREVIEW_GATEWAY_URL` is set. It accepts only `127.0.0.1`, `localhost`, and `[::1]`.
