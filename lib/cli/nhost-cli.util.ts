import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { renderDashboard } from '../operations/nhost-report.util.js';
import { NhostConnection } from '../services/nhost-connection.service.js';
import { NhostRegistry } from '../services/nhost-registry.service.js';
import {
  dashboard,
  validateProject,
} from '../operations/nhost-diagnostics.util.js';
import { check } from '../utils/nhost-error.util.js';
import { NHOST_SERVICES } from '../nhost.constants.js';
import type { NhostOptions } from '../interfaces/nhost-module-options.interface.js';
async function installedSdk() {
  let path = dirname(fileURLToPath(import.meta.resolve('@nhost/nhost-js')));
  while (dirname(path) !== path) {
    try {
      const contents = JSON.parse(
        await readFile(resolve(path, 'package.json'), 'utf8'),
      );
      if (contents.name === '@nhost/nhost-js') return String(contents.version);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    path = dirname(path);
  }
  throw Error('SDK package not found');
}
const pkg = '@usex/nestjs-nhost';
const templates = {
  guard: `import { UseGuards } from '@nestjs/common'
import { NhostAuthGuard } from '${pkg}/auth'
export const Protected = () => UseGuards(NhostAuthGuard)`,
  policy: `import { NhostPolicy } from '${pkg}/auth'
export const Editor = () => NhostPolicy(user => user.role === 'editor')`,
  action: `import { Body, Controller, Post, UseGuards } from '@nestjs/common'
import { NhostAction,NhostWebhookGuard } from '${pkg}/events'
@Controller('actions')
@UseGuards(NhostWebhookGuard)
export class ActionsController {
 @Post('validate') @NhostAction('validate')
 validate(@Body() body:{input:{title:unknown}}){return {valid:typeof body.input.title==='string'}}
}`,
  webhook: `import { Injectable } from '@nestjs/common'
import { OnNhostEvent,NhostIdempotent,type Delivery } from '${pkg}/events'
@Injectable()
export class CreatedHandler {
 @OnNhostEvent('created', payload=>typeof payload==='object'&&payload!==null)
 @NhostIdempotent()
 async receive(event:Delivery){throw new Error('Implement processing for '+event.name)}
}`,
};
export const commands =
  'init | validate | inspect | graph | doctor | dashboard | generate guard|policy|webhook|action | codegen schema.graphql operations.graphql output.ts | drift previous.graphql current.graphql';
/** Config files are local trusted operator inputs. Never evaluate them as code. */
export async function runCli(args: string[], dir: string) {
  const [command, a, b, c] = args;
  const read = (file: string) => readFile(resolve(dir, file), 'utf8');
  const write = async (file: string, content: string) => {
    await writeFile(resolve(dir, file), content + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
    return { created: file };
  };
  if (command === 'init')
    return write(
      'nhost.tools.json',
      JSON.stringify(
        { projects: [{ name: 'default', timeoutMs: 5000 }] },
        null,
        2,
      ),
    );
  if (command === 'generate') {
    check(a && Object.hasOwn(templates, a), 'Unknown generator');
    if (a === 'action' && b && c) {
      const { generateAction } =
        await import('../codegen/nhost-codegen.util.js');
      return write('nhost-action.ts', generateAction(await read(b), c));
    }
    return write('nhost-' + a + '.ts', templates[a as keyof typeof templates]);
  }
  if (command === 'codegen' || command === 'drift') {
    check(a && b, 'Two input files required');
    const { generateOperations, schemaDrift } =
      await import('../codegen/nhost-codegen.util.js');
    if (command === 'codegen') {
      check(c, 'Output file required');
      return write(c, generateOperations(await read(a), await read(b)));
    }
    const drift = schemaDrift(await read(a), await read(b));
    return { ...drift, failed: !!drift.breaking.length };
  }
  if (
    !['inspect', 'dashboard', 'doctor', 'validate', 'graph'].includes(
      command ?? '',
    )
  )
    return { usage: commands, failed: !!command && command !== '--help' };
  const config = JSON.parse(await read(a ?? 'nhost.tools.json')) as {
    projects: NhostOptions[];
    production?: boolean;
    healthPath?: string;
  };
  check(
    Array.isArray(config.projects) && config.projects.length,
    'Provide projects',
  );
  const projects = config.projects.map((p) => {
    check(
      !p.admin && !p.configure && !p.client && !p.tenants && !p.session,
      'Use non-privileged project settings',
    );
    if (typeof p.jwt?.key === 'string') p.jwt.key = new URL(p.jwt.key);
    return validateProject(p, config.production);
  });
  check(
    new Set(projects.map((p) => p.name)).size === projects.length,
    'Duplicate project',
  );
  if (command === 'graph')
    return {
      edges: projects.flatMap((p) => NHOST_SERVICES.map((s) => [p.name, s])),
    };
  if (command !== 'doctor' && command !== 'dashboard') return { projects };
  const registry = new NhostRegistry();
  for (const p of config.projects)
    registry.add(await NhostConnection.connect(p.name ?? 'default', p));
  const sdk = await installedSdk();
  const jwks = await Promise.all(
    config.projects.map(async (p) => {
      if (!(p.jwt?.key instanceof URL)) return 'skipped';
      try {
        const res = await fetch(p.jwt.key, {
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
        const { keys } = (await res.json()) as { keys: JsonWebKey[] };
        return res.ok &&
          Array.isArray(keys) &&
          keys.some(
            (k) =>
              k.kty &&
              k.kty !== 'oct' &&
              !k.d &&
              (!k.alg || p.jwt!.algorithms.includes(k.alg)),
          )
          ? 'up'
          : 'down';
      } catch {
        return 'down';
      }
    }),
  );
  const report = await dashboard(registry, config.healthPath);
  if (command === 'dashboard')
    return write(b ?? 'nhost-report.html', renderDashboard(report));
  return {
    sdk,
    jwks,
    report,
    failed:
      !/^4\.(1[1-9]|[2-9]\d|\d{3,})\./.test(sdk) ||
      jwks.includes('down') ||
      report.some((p) => p.services.some((s) => s.state === 'down')),
  };
}
