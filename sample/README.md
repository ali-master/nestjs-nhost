# Document service

From the repository root run npm ci and npm run local -- dev. Run npm run sample for Express and Apollo, npm run sample -- --fastify for Fastify and Mercurius, or npm run worker for a standalone job. The default HTTP listener binds to 127.0.0.1:3000. Use PORT to change it. Run npm run local -- test and npm run test:sample for a complete automated walkthrough. It provisions an isolated user and runs both adapters sequentially.

For a manual run sign up or sign in via the local Auth SDK. Send Authorization Bearer with its accessToken. Alternatively use POST /login with JSON email and password and the exact trusted Origin specified by FRONTEND_ORIGIN. The secure cookie flow requires HTTPS in the browser. The service defaults to https://localhost:3000 for the trusted frontend. Put the backend behind a TLS reverse proxy. Cookie writes require a matching origin.

| Endpoint | Operation |
| --- | --- |
| GET /ready | Four individual dependency results |
| GET /documents/me | Verified subject |
| POST /documents | Store a title with a Hasura owner preset |
| GET /documents | List the caller's documents |
| POST /graphql | Query { titles } |
| POST /files | Multipart files, up to three files of 2 MiB |
| GET /documents/private/:id | Owner-only bytes as an attachment |
| GET /documents/signed/:id | Time-limited URL |
| POST /documents/report | Invoke /report with a signed canReport boolean claim |
| POST /hooks/created and /hooks/validate | Verified event and Action handlers |

The standard local token lacks canReport. The example deliberately denies this route until a trusted issuer adds the claim. The worker and live tests call /report directly. Never accept that claim from the body.

The main project comes from the local env file. To connect a second provisioned project, set SECOND_SUBDOMAIN, SECOND_REGION, SECOND_JWKS and SECOND_ISSUER and send x-project equal to secondary. Install matching documents schema and owner rules there first. The default test never targets another project. See [production controls](../SECURITY.md), [service configuration](config.ts) and the [test driver](../scripts/sample.mjs).

