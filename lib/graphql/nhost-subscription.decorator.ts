import { SetMetadata } from '@nestjs/common';
import { MetadataScanner } from '@nestjs/core';
import type { NhostSubscriptions } from './nhost-subscriptions.service.js';
import type { ExecutionResult, SubscribePayload } from 'graphql-ws';
const SUB = Symbol('subscription');
export const OnNhostSubscription = (payload: SubscribePayload) =>
  SetMetadata(SUB, payload);
/** Explicit binding prevents one socket from being shared between identities. */
export function bindSubscriptions(
  owner: Pick<NhostSubscriptions, 'client'>,
  target: object,
  error: (reason: unknown) => void,
) {
  const stops: Array<() => void> = [];
  const close = () => {
    for (const stop of stops.splice(0)) stop();
  };
  try {
    for (const name of new MetadataScanner().getAllMethodNames(
      Object.getPrototypeOf(target),
    )) {
      const fn = Reflect.get(target, name);
      const payload = Reflect.getMetadata(SUB, fn);
      if (payload)
        stops.push(
          owner.client.subscribe(payload, {
            next: (result: ExecutionResult) => {
              Promise.resolve()
                .then(() => fn.call(target, result))
                .catch(error);
            },
            error,
            complete: () => {},
          }),
        );
    }
    return close;
  } catch (e) {
    close();
    throw e;
  }
}
