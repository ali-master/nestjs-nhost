import { createClient, type ClientOptions } from 'graphql-ws';

/** Own a lazy graphql-transport-ws connection per identity with fresh credentials on reconnect. */
export class NhostSubscriptions {
  readonly client;
  /** Provide a trusted endpoint and a token supplier for this identity only. */
  constructor(
    url: string,
    accessToken: () => Promise<string>,
    webSocketImpl?: ClientOptions['webSocketImpl'],
  ) {
    this.client = createClient({
      url,
      webSocketImpl,
      lazy: true,
      connectionParams: async () => ({
        headers: { Authorization: 'Bearer ' + (await accessToken()) },
      }),
    });
  }
  /** Reconnect active subscriptions after a token rotation. */
  renew() {
    this.client.terminate();
  }
  /** Dispose sockets and retries when Nest closes the provider. */
  async onModuleDestroy() {
    await this.client.dispose();
  }
}
