import { execFileSync } from 'node:child_process';
import {
  readdirSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const cwd = mkdtempSync(join(tmpdir(), 'nhost-skills-'));
const names = readdirSync('skills').filter((x) => x.startsWith('nestjs-nhost'));
const run = (...args) =>
  execFileSync(
    'npx',
    ['--yes', 'skills@1.12.2', 'add', resolve('skills'), ...args],
    {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: cwd,
        CODEX_HOME: join(cwd, '.codex'),
        DISABLE_TELEMETRY: '1',
        CI: '1',
      },
    },
  );
try {
  const listed = run('--list');
  assert.equal(names.length, 7);
  for (const name of names) assert.ok(listed.includes(name), name);
  run('--skill', ...names, '--agent', 'codex', '--copy', '-y');
  for (const name of names) {
    const installed = ['.agents', '.codex']
      .map((folder) => join(cwd, folder, 'skills', name, 'SKILL.md'))
      .find(existsSync);
    assert.ok(installed, name);
    assert.equal(
      readFileSync(installed, 'utf8'),
      readFileSync('skills/' + name + '/SKILL.md', 'utf8'),
    );
  }
  console.log('Verified discovery and installation of', names.length, 'skills');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
