import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
/** Test-only. Supply a trusted compose file using project-scoped resources and ephemeral ports. */
export class NhostTestContainer {
  readonly name = 'nhost-test-' + randomUUID();
  private stopped = false;
  private constructor(
    private readonly file: string,
    private readonly execute: (args: string[]) => Promise<string>,
  ) {}
  private command(...args: string[]) {
    return this.execute([
      'compose',
      '-p',
      this.name,
      '-f',
      resolve(this.file),
      ...args,
    ]);
  }
  static async start(
    file: string,
    run: (args: string[]) => Promise<string> = async (args) =>
      (await promisify(execFile)('docker', args, { timeout: 240000 })).stdout,
  ) {
    const stack = new NhostTestContainer(file, run);
    try {
      await stack.command('up', '--detach', '--wait', '--wait-timeout', '210');
      return stack;
    } catch (e) {
      await stack.stop();
      throw e;
    }
  }
  async port(service: string, internal: number) {
    if (
      !/^[a-z][a-z0-9_-]*$/.test(service) ||
      !Number.isInteger(internal) ||
      internal < 1 ||
      internal > 65535
    )
      throw new RangeError('Invalid service port');
    const address = await this.command('port', service, String(internal));
    const port = Number(address.trim().match(/:(\d+)$/)?.[1]);
    if (!port) throw new Error('Port unavailable');
    return port;
  }
  async stop() {
    if (!this.stopped) {
      await this.command('down', '--volumes');
      this.stopped = true;
    }
  }
}
