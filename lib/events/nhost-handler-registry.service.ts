import { Injectable, Inject } from '@nestjs/common';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { NhostError } from '../errors/nhost.error.js';
import { check } from '../utils/nhost-error.util.js';
import {
  HANDLER,
  RETRY,
  UNIQUE,
  type RetryOptions,
} from './nhost-handler.decorator.js';

export interface Delivery {
  tenant: string;
  name: string;
  id: string;
  payload: unknown;
}
export interface HandlerOptions {
  unique: boolean;
  retry: RetryOptions;
}
@Injectable()
export class NhostHandlerRegistry {
  private readonly handlers = new Map<
    string,
    HandlerOptions & {
      validate: (value: unknown) => boolean;
      run: (event: Delivery) => Promise<void>;
    }
  >();
  constructor(
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
    @Inject(MetadataScanner) private readonly scanner: MetadataScanner,
  ) {}
  onModuleInit() {
    for (const w of this.discovery.getProviders()) {
      const instance = w.instance;
      if (!instance || typeof instance !== 'object') continue;
      for (const method of this.scanner.getAllMethodNames(
        Object.getPrototypeOf(instance),
      )) {
        const fn = instance[method];
        if (typeof fn !== 'function') continue;
        const info = Reflect.getMetadata(HANDLER, fn);
        if (!info) continue;
        check(
          w.isDependencyTreeStatic() && !w.isTransient,
          'Handlers must be singletons',
        );
        check(
          info.name && !this.handlers.has(info.name),
          'Missing or duplicate event name',
        );
        const retry: RetryOptions = Reflect.getMetadata(RETRY, fn) ?? {
          attempts: 1,
          delayMs: 0,
        };
        check(
          Number.isSafeInteger(retry.attempts) &&
            retry.attempts > 0 &&
            retry.attempts <= 32 &&
            Number.isSafeInteger(retry.delayMs) &&
            retry.delayMs >= 0,
          'Invalid retry policy',
        );
        this.handlers.set(info.name, {
          validate: info.validate,
          run: fn.bind(instance),
          unique: !!Reflect.getMetadata(UNIQUE, fn),
          retry,
        });
      }
    }
  }
  names() {
    return [...this.handlers.keys()];
  }
  options(event: Delivery): HandlerOptions {
    const item = this.handlers.get(event.name);
    if (
      !item ||
      typeof event.id !== 'string' ||
      typeof event.tenant !== 'string' ||
      !event.id.trim() ||
      !event.tenant.trim() ||
      event.id.length > 180 ||
      event.tenant.length > 180 ||
      item.validate(event.payload) !== true
    )
      throw new NhostError('webhook');
    return { unique: item.unique, retry: { ...item.retry } };
  }
  /** Dispatch validated, authenticated deliveries from a trusted inbox. */
  async dispatch(event: Delivery) {
    this.options(event);
    await this.handlers.get(event.name)!.run(event);
  }
}
