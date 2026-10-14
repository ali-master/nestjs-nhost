import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';
const runner = new SchematicTestRunner(
  'nhost',
  resolve('schematics/collection.json'),
);
const module = 'apps/api/src/app.module.ts';
let tree = Tree.empty();
tree.create(
  module,
  "import { Module } from '@nestjs/common'; @Module({ imports: [] }) export class AppModule {}",
);
const run = (kind) => runner.runSchematic(kind, { module }, tree);
for (const name of [
  'setup',
  'auth',
  'setup',
  'service',
  'graphql',
  'storage',
  'testing',
]) {
  tree = await run(name);
  const before = tree.files.map((file) => tree.readText(file));
  tree = await run(name);
  assert.deepEqual(
    tree.files.map((file) => tree.readText(file)),
    before,
  );
}
const dir = mkdtempSync('./.schematics-');
try {
  for (const file of tree.files) {
    mkdirSync(dirname(dir + file), { recursive: true });
    writeFileSync(dir + file, tree.readText(file));
  }
  writeFileSync(
    dir + '/tsconfig.json',
    JSON.stringify({ extends: '../tsconfig.json', include: ['apps/**/*.ts'] }),
  );
  execFileSync('node_modules/.bin/tsc', ['-p', dir, '--noEmit'], {
    stdio: 'inherit',
  });
  tree.overwrite('apps/api/src/nhost.setup.ts', '// user edits');
  await assert.rejects(run('setup'));
  console.log('Six schematics compiled, repeated and protected edits');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
