/** Secrets must come from trusted application configuration. */
export interface WebhookOptions {
  /** Hasura header value configured using value_from_env. */
  secret: string;
  /** Incoming secret header, default x-webhook-secret. */
  header?: string;
  /** Optional additional verification for providers with a real raw-body signature scheme. */
  verify?: (
    raw: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ) => boolean | Promise<boolean>;
}
