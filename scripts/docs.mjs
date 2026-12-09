import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  existsSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import assert from 'node:assert/strict';
const dir = mkdtempSync('./.docs-');
const paths = [
  'README.md',
  'CONTRIBUTING.md',
  'sample/README.md',
  ...readdirSync('docs')
    .filter((f) => f.endsWith('.md'))
    .map((f) => 'docs/' + f),
  ...readdirSync('skills').map((f) => 'skills/' + f + '/SKILL.md'),
];
let count = 0;
try {
  for (const file of paths) {
    const md = readFileSync(file, 'utf8');
    for (const match of md.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (!match[1].startsWith('https:'))
        assert.ok(
          existsSync(resolve(dirname(file), match[1])),
          file + ' broken link ' + match[1],
        );
    }
    for (const match of md.matchAll(/```(?:ts|typescript)\n([\s\S]*?)```/g)) {
      writeFileSync(
        dir + '/' + ++count + '-' + file.replaceAll('/', '-') + '.ts',
        match[1],
      );
    }
  }
  writeFileSync(
    dir + '/tsconfig.json',
    JSON.stringify({
      extends: '../tsconfig.json',
      include: ['*.ts'],
      compilerOptions: { noUnusedLocals: false, noUnusedParameters: false },
    }),
  );
  execFileSync('node_modules/.bin/tsc', ['-p', dir, '--noEmit'], {
    stdio: 'inherit',
  });
  console.log(
    'Checked',
    count,
    'TypeScript examples and links in',
    paths.length,
    'files',
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
