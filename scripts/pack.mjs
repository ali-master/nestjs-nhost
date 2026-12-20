import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'nhost-consumer-'));
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const { name } = manifest;
assert.equal(name, '@usex/nestjs-nhost');
const majors = process.env.NEST_MAJOR ? [process.env.NEST_MAJOR] : ['11', '12'];
const runtimes = process.env.NODE_MATRIX?.split(',') ?? [process.execPath];
try {
  const [packed] = JSON.parse(
    execFileSync(
      'npm',
      [
        'pack',
        '--json',
        '--silent',
        '--ignore-scripts',
        '--pack-destination',
        dir,
      ],
      { encoding: 'utf8' },
    ),
  );
  for (const { path } of packed.files)
    assert.match(
      path,
      /^(dist\/|README.md$|SECURITY.md$|CONTRIBUTING.md$|CODE_OF_CONDUCT.md$|LICENSE$|CHANGELOG.md$|package.json$|docs\/|skills\/|assets\/logo.svg$|schematics\/)/,
    );
  console.log(
    packed.filename,
    packed.size,
    'bytes packed',
    packed.unpackedSize,
    'unpacked',
    packed.files.length,
    'files',
  );
  for (const major of majors) {
    const cwd = mkdtempSync(join(dir, 'app-'));
    const write = (file, contents) => writeFileSync(join(cwd, file), contents);
    const run = (cmd, args) =>
      execFileSync(cmd, args, {
        cwd,
        stdio: 'inherit',
        env: { ...process.env, NODE_PATH: '' },
      });
    write(
      'package.json',
      JSON.stringify({
        name: 'external-consumer',
        private: true,
        type: 'module',
      }),
    );
    run('npm', [
      'install',
      '--ignore-scripts',
      '--no-fund',
      '--no-audit',
      join(dir, packed.filename),
      '@nestjs/common@' + major,
      '@nestjs/core@' + major,
      '@nhost/nhost-js@4.11.0',
      'rxjs@7',
      'reflect-metadata@0.2',
      '@types/node@22',
    ]);
    for (const dep of [
      '@nestjs/terminus',
      '@nestjs/testing',
      'graphql-ws',
      'prom-client',
      'vitest',
      '@angular-devkit/schematics',
    ])
      assert.equal(existsSync(join(cwd, 'node_modules', dep)), false, dep);
    write(
      'app.ts',
      `import 'reflect-metadata'
import {Module,Injectable} from '@nestjs/common'
import {NestFactory} from '@nestjs/core'
import {NhostModule,InjectNhost,type NhostClient,type NhostOptions} from '${name}'
import assert from 'node:assert/strict'
type Assert<T extends true>=T
type Contract=Assert<0 extends (1 & NhostClient['auth']['signInEmailPassword'])?false:true>
const options:NhostOptions={subdomain:'sample',region:'eu-central-1'}
@Injectable()
class Service{
 constructor(@InjectNhost() readonly client:NhostClient){}
}
@Module({imports:[NhostModule.forRoot(options)],providers:[Service]})
class App{}
async function run(){
 const app=await NestFactory.createApplicationContext(App,{logger:false,abortOnError:false})
 const client=app.get(Service).client
 assert.equal(client.graphql.url,'https://sample.graphql.eu-central-1.nhost.run/v1')
 assert.equal(typeof client.auth.signInEmailPassword,'function')
 assert.equal(Reflect.getMetadata('design:paramtypes',Service).length,1)
 await app.close()
}
run().catch(e=>{console.error(e);process.exitCode=1})`,
    );
    const entries = ['', '/auth', '/events', '/storage', '/testing'].map(
      (s) => name + s,
    );
    write(
      'check.cjs',
      `for (const path of ${JSON.stringify(entries)}) if(!Object.keys(require(path)).length) throw Error(path)`,
    );
    write(
      'check.mjs',
      `for (const path of ${JSON.stringify(entries)}) if(!Object.keys(await import(path)).length) throw Error(path)`,
    );
    const flags = [
      '--strict',
      '--types',
      'node',
      '--target',
      'ES2023',
      '--experimentalDecorators',
      '--emitDecoratorMetadata',
      '--skipLibCheck',
      '--module',
      'ESNext',
      '--moduleResolution',
      'Bundler',
      'app.ts',
    ];
    run(resolve('node_modules/.bin/tsc'), flags);
    for (const node of runtimes) {
      for (const file of ['app.js', 'check.mjs', 'check.cjs'])
        run(node, [file]);
      console.log(
        'Verified',
        execFileSync(node, ['-v'], { encoding: 'utf8' }).trim(),
        'Nest',
        JSON.parse(
          readFileSync(join(cwd, 'node_modules/@nestjs/core/package.json')),
        ).version,
        'ESM, require and decorators',
      );
    }
  }
  for (const entry of Object.keys(manifest.exports))
    if (!entry.endsWith('.json')) await import(name + entry.slice(1));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
