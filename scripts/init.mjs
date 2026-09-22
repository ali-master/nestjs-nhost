import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('.local', { recursive: true, mode: 0o700 });
for (const profile of ['dev', 'test', 'lite']) {
  const file = '.local/' + profile + '.env';
  if (!existsSync(file))
    writeFileSync(
      file,
      ['ADMIN', 'JWT', 'DB_PASSWORD', 'S3', 'WEBHOOK']
        .map((k) => 'LOCAL_' + k + '=' + randomBytes(32).toString('hex'))
        .join('\n') +
        '\n' +
        (profile === 'test'
          ? 'AUTH_PORT=24009\nGRAPH_PORT=28089\nSTORAGE_PORT=25009\nFUNCTIONS_PORT=23009\n'
          : ''),
      { flag: 'wx', mode: 0o600 },
    );
}
