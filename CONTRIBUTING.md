# Contributing

Use npm and a supported Node version. Run npm ci, npm run typecheck, npm run lint and npm run coverage. For SDK changes also run the [local integration checks](docs/local-development.md). Verify examples with npm run test:docs, npm run test:skills, npm run test:schematics and npm run test:pack.

Use focused Conventional Commits. Add regression tests, preserve request isolation and update the [matrix](docs/coverage.md). Keep transports optional and secrets out of snapshots. Explain test limitations and include reproducible steps. Follow the [code of conduct](CODE_OF_CONDUCT.md).

Release preparation is manual. Review the changelog, version, npm package identity, file list, audit and CI evidence. The release preparation job creates a tarball only. A maintainer must separately authorize distribution.

