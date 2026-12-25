/** Explicit trusted management transport. Keep it outside the user request graph. */
export class NhostMetadataService {
  constructor(
    private readonly execute: (command: {
      type: string;
      args: unknown;
      resource_version?: number;
    }) => Promise<unknown>,
  ) {}
  export() {
    return this.execute({ type: 'export_metadata', args: {} });
  }
  check() {
    return this.execute({ type: 'get_inconsistent_metadata', args: {} });
  }
  replace(metadata: unknown, version: number) {
    if (!Number.isSafeInteger(version) || version < 1)
      throw new RangeError('Metadata resource version required');
    return this.execute({
      type: 'replace_metadata',
      args: { metadata, allow_inconsistent_metadata: false },
      resource_version: version,
    });
  }
}
