#!/usr/bin/env node
import { runCli } from './nhost-cli.util.js';
import { NhostError } from '../errors/nhost.error.js';
runCli(process.argv.slice(2), process.cwd())
  .then((result) => {
    console.log(JSON.stringify(result, null, 2));
    if ('failed' in result && result.failed) process.exitCode = 1;
  })
  .catch((e: unknown) => {
    console.error(
      e instanceof NhostError
        ? e.message
        : 'Command failed. Check file paths, optional peers, permissions and input.',
    );
    process.exitCode = 1;
  });
