import {
  Module,
  UseGuards,
  Inject,
  ForbiddenException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import multipart from '@fastify/multipart';
import { TerminusModule } from '@nestjs/terminus';
import { GraphQLModule, Resolver, Query } from '@nestjs/graphql';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { MercuriusDriver, type MercuriusDriverConfig } from '@nestjs/mercurius';
import {
  NhostExceptionFilter,
  type NhostRequest,
  type RequestLike,
} from '@usex/nestjs-nhost';
import {
  NhostAuthGuard,
  NhostContext,
  nhostRequest,
} from '@usex/nestjs-nhost/auth';
import { NhostHealthIndicator } from '@usex/nestjs-nhost/health';
import { NHOST_WEBHOOK, NhostWebhookGuard } from '@usex/nestjs-nhost/events';
import {
  Access,
  Deliveries,
  DocumentRoutes,
  Documents,
  sameOrigin,
} from './documents.js';
import { ExpressUpload, FastifyUpload, limits } from './uploads.js';
import { projects } from './config.js';

@Resolver()
@UseGuards(NhostAuthGuard)
class DocumentResolver {
  constructor(@Inject(Documents) private readonly docs: Documents) {}
  @Query(() => [String])
  async titles(@NhostContext() ctx: NhostRequest) {
    return (await this.docs.list(ctx)).map((row) => row.title);
  }
}
class BrowserGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = nhostRequest(context);
    if (
      req.headers.cookie &&
      'method' in req &&
      !['GET', 'HEAD', 'OPTIONS'].includes(String(req.method))
    )
      sameOrigin(req);
    if (Array.isArray(req.headers['x-project'])) throw new ForbiddenException();
    return true;
  }
}
/** Start the same application with either supported HTTP and GraphQL pair. */
export async function createApp(fastify = false) {
  const { main } = projects();
  @Module({
    imports: [
      main,
      TerminusModule,
      fastify
        ? GraphQLModule.forRoot<MercuriusDriverConfig>({
            driver: MercuriusDriver,
            autoSchemaFile: true,
            context: (request: RequestLike) => ({ req: request }),
          })
        : GraphQLModule.forRoot<ApolloDriverConfig>({
            driver: ApolloDriver,
            autoSchemaFile: true,
            playground: false,
          }),
    ],
    controllers: [
      Access,
      DocumentRoutes,
      Deliveries,
      fastify ? FastifyUpload : ExpressUpload,
    ],
    providers: [
      { provide: APP_GUARD, useClass: BrowserGuard },
      Documents,
      DocumentResolver,
      NhostExceptionFilter,
      NhostHealthIndicator,
      NhostWebhookGuard,
      {
        provide: NHOST_WEBHOOK,
        useFactory: () => ({ secret: process.env.LOCAL_WEBHOOK }),
      },
    ],
  })
  class AppModule {}
  const adapter = new FastifyAdapter();
  if (fastify) await adapter.getInstance().register(multipart, { limits });
  const options = { abortOnError: false, logger: false as const };
  const app = fastify
    ? await NestFactory.create(AppModule, adapter, options)
    : await NestFactory.create(AppModule, options);
  app.useGlobalFilters(app.get(NhostExceptionFilter));
  return app;
}
