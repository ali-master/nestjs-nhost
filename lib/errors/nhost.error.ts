import { HttpException } from '@nestjs/common';

const statuses = {
  configuration: 500,
  connection: 500,
  tenant: 404,
  authentication: 401,
  expired: 401,
  session: 401,
  authorization: 403,
  graphql: 502,
  storage: 502,
  functions: 502,
  auth: 502,
  network: 503,
  timeout: 504,
  cancelled: 408,
  upload: 413,
  webhook: 401,
};

/** Stable error identifiers safe for API consumers. */
export type NhostErrorCode = keyof typeof statuses;

/** A sanitized exception with no upstream body, request or credentials. */
export class NhostError extends HttpException {
  /** Preserve useful upstream client status codes without copying exception messages. */
  constructor(
    readonly code: NhostErrorCode,
    readonly upstreamStatus?: number,
    hint?: string,
  ) {
    const status =
      upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500
        ? upstreamStatus
        : statuses[code];
    super(
      { statusCode: status, code, message: hint ?? 'Nhost ' + code + ' error' },
      status,
    );
  }
}
