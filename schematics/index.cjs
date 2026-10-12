const { parse } = require('@babel/parser');
const { SchematicsException } = require('@angular-devkit/schematics');
const { posix } = require('node:path');
const examples = {
  setup: `import { NhostModule } from '@usex/nestjs-nhost'
export const nhostRoot = NhostModule.forRoot()
`,
  auth: `import { NhostModule } from '@usex/nestjs-nhost'
import { NhostAuthGuard } from '@usex/nestjs-nhost/auth'
import { APP_GUARD } from '@nestjs/core'
export const nhostRoot = NhostModule.forRootAsync({
  useFactory: () => {
    const key = process.env.NHOST_JWKS
    if (!key) throw Error('Set NHOST_JWKS to the project JWKS URL')
    return { jwt: { key: new URL(key), algorithms: ['RS256'] } }
  }
})
export const nhostGuard = {provide: APP_GUARD, useClass: NhostAuthGuard}
`,
  graphql: `import { Injectable } from '@nestjs/common'
import { InjectNhostGraphQL, type NhostClient } from '@usex/nestjs-nhost'
@Injectable()
export class NhostQueries {
  constructor(@InjectNhostGraphQL() private readonly graphql: NhostClient['graphql']) {}
  async schemaName() { return (await this.graphql.request({query:'{ __typename }'})).body.data }
}
`,
  storage: `import { uploadFile } from '@usex/nestjs-nhost/storage'
export const avatar = (buffer: Buffer) => uploadFile(buffer, 'avatar.png', 2000000, 'image/png')
`,
  service: `import { Injectable } from '@nestjs/common'
import { InjectNhost, type NhostClient } from '@usex/nestjs-nhost'
@Injectable()
export class NhostService {
  constructor(@InjectNhost() readonly client: NhostClient) {}
  async status() { return (await this.client.auth.healthCheckGet()).status }
}
`,
  testing: `import { NhostMockClient, NhostTestingModule } from '@usex/nestjs-nhost/testing'
export function nhostFixture() {
  const mock = new NhostMockClient()
  return { mock, imports: [NhostTestingModule.forRoot(mock)] }
}
`,
};
/** Insert only into literal Nest metadata, preserving existing comments and expressions. */
function register(source, auth) {
  const ast = parse(source, {
    sourceType: 'module',
    plugins: ['typescript', 'decorators-legacy'],
  });
  const modules = ast.program.body
    .flatMap((node) => (node.declaration ?? node).decorators ?? [])
    .map((d) => d.expression)
    .filter((e) => e.callee?.name === 'Module');
  const metadata = modules[0]?.arguments[0];
  if (
    modules.length !== 1 ||
    metadata?.type !== 'ObjectExpression' ||
    metadata.properties.some((p) => p.type !== 'ObjectProperty' || p.computed)
  )
    throw new SchematicsException('Expected one literal @Module object');
  const edits = [];
  const insert = (field, symbol) => {
    const prop = metadata.properties.find(
      (p) => (p.key.name ?? p.key.value) === field,
    );
    if (!prop) edits.push([metadata.start + 1, field + ':[' + symbol + '],']);
    else {
      if (prop.value.type !== 'ArrayExpression')
        throw new SchematicsException('Expected literal ' + field + ' array');
      if (prop.value.elements.some((e) => e?.name === symbol)) return;
      edits.push([prop.value.start + 1, symbol + ',']);
    }
  };
  insert('imports', 'nhostRoot');
  if (auth) insert('providers', 'nhostGuard');
  const path = './nhost.setup';
  const existing = ast.program.body.find(
    (n) => n.type === 'ImportDeclaration' && n.source.value === path,
  );
  const statement =
    'import { nhostRoot' +
    (auth ? ', nhostGuard' : '') +
    " } from './nhost.setup';\n";
  if (existing) {
    if (auth && !existing.specifiers.some((s) => s.local.name === 'nhostGuard'))
      edits.push([existing.specifiers[0].start, 'nhostGuard, ']);
  } else {
    if (/\b(nhostRoot|NhostModule|nhostGuard)\b/.test(source))
      throw new SchematicsException('Review existing Nhost registration first');
    edits.push([ast.program.directives.at(-1)?.end ?? 0, '\n' + statement]);
  }
  for (const [at, text] of edits.sort((a, b) => b[0] - a[0]))
    source = source.slice(0, at) + text + source.slice(at);
  return source;
}
/** Never overwrite user edits, including an edited generated setup. */
for (const [kind, text] of Object.entries(examples)) {
  exports[kind] =
    ({ module = 'src/app.module.ts' } = {}) =>
    (tree) => {
      if (
        !/^[\w./-]+\.ts$/.test(module) ||
        module.split('/').includes('..') ||
        !tree.exists(module)
      )
        throw new SchematicsException('Supply an existing module path');
      const setup = kind === 'setup' || kind === 'auth';
      const path = posix.join(
        posix.dirname(module),
        'nhost.' + (setup ? 'setup' : kind) + '.ts',
      );
      const prior = tree.exists(path) ? tree.readText(path) : undefined;
      const auth = kind === 'auth' || prior === examples.auth;
      if (
        prior !== undefined &&
        prior !== text &&
        !(setup && [examples.setup, examples.auth].includes(prior))
      )
        throw new SchematicsException('Preserving edited file ' + path);
      if (setup) {
        const source = tree.readText(module);
        const updated = register(source, auth);
        if (updated !== source) tree.overwrite(module, updated);
      }
      if (prior === undefined) tree.create(path, text);
      else if (kind === 'auth' && prior === examples.setup)
        tree.overwrite(path, text);
      return tree;
    };
}
