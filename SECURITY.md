# Security policy

Report issues privately to the maintainer through GitHub private vulnerability reporting when available. Otherwise request a private channel from the maintainer before sharing details. Do not put credentials, JWTs, signed links or user records in public issues. Include versions, impact and a minimal redacted reproduction. This is a pre-release package.

## Deployment checklist

- Pin the issuer's algorithms, validate issuer, audience and session token type when available, and require a matching signed user ID. Never authorize from decoded SDK session fields.
- Keep service URLs in trusted configuration. Give independent projects independent trust roots. Do not forward arbitrary headers, URLs or SDK options from a request.
- Put admin secrets in a managed server-side secret store. Keep privileged modules separate and grant only required permissions. SDK transports, middleware and observers execute trusted application code.
- Enforce Hasura row and bucket policies. Keep direct database roles least-privileged. Scope idempotency records to the relevant project.
- Use TLS, HttpOnly Secure cookies, origin and CSRF validation, rate limits, file content validation, malware controls and bounded body sizes. The local sample is for development.
- Use a server-side session store, lock refresh operations across instances and revoke credentials on sign-out. Do not log SDK errors, session objects or authorization headers.
- Isolate local Docker networks. Keep .local out of source control. Rotate exposed credentials immediately. Do not reuse local settings for production.

