import { SetMetadata } from '@nestjs/common';
export const HANDLER = Symbol('nhost.event');
export const RETRY = Symbol('nhost.retry');
export const UNIQUE = Symbol('nhost.unique');
export interface RetryOptions {
  attempts: number;
  delayMs: number;
  backoff?: 'fixed' | 'exponential';
}
export const OnNhostEvent = (
  name: string,
  validate: (body: unknown) => boolean,
) => SetMetadata(HANDLER, { name, validate });
export const NhostRetry = (options: RetryOptions) =>
  SetMetadata(RETRY, options);
export const NhostIdempotent = () => SetMetadata(UNIQUE, true);
