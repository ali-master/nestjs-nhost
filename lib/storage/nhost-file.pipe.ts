import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { check } from '../utils/nhost-error.util.js';
export interface FilePolicy {
  maxBytes: number;
  types: readonly string[];
  extensions: readonly string[];
  /** Supply content sniffing, malware scanning or both. */
  inspect: (file: File) => Promise<boolean>;
  transform?: (file: File) => Promise<File>;
}
export class NhostFilePipe implements PipeTransform<File, Promise<File>> {
  constructor(private readonly policy: FilePolicy) {
    check(
      Number.isSafeInteger(policy.maxBytes) && policy.maxBytes > 0,
      'Invalid file limit',
    );
  }
  private async verify(f: File) {
    if (
      !(f instanceof File) ||
      !f.size ||
      f.size > this.policy.maxBytes ||
      !this.policy.types.includes(f.type) ||
      !this.policy.extensions.some((ext) =>
        f.name.toLowerCase().endsWith('.' + ext),
      ) ||
      !(await this.policy.inspect(f))
    )
      throw new BadRequestException('File rejected');
  }
  async transform(input: File) {
    await this.verify(input);
    if (!this.policy.transform) return input;
    const output = await this.policy.transform(input);
    await this.verify(output);
    return output;
  }
}
