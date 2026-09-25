import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  StreamableFile,
  UseGuards,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  InjectNhostAdmin,
  InjectNhostConnection,
  type NhostClient,
  type NhostConnection,
  type NhostRequest,
  type RequestLike,
} from '@usex/nestjs-nhost';
import {
  NhostAuthGuard,
  NhostContext,
  NhostRoles,
  NhostUserId,
  NhostRequireClaims,
  sessionCookie,
} from '@usex/nestjs-nhost/auth';
import {
  NhostWebhookGuard,
  NhostEvent,
  NhostAction,
} from '@usex/nestjs-nhost/events';
import { NhostHealthIndicator } from '@usex/nestjs-nhost/health';
import { Readable } from 'node:stream';

/** Hasura enforces owner permissions on both operations. */
@Injectable()
export class Documents {
  async list(ctx: NhostRequest) {
    return (
      await ctx.client.graphql.request<{
        documents: { id: string; title: string }[];
      }>({
        query:
          'query Documents { documents(limit:50,order_by:{created_at:desc}) { id title } }',
      })
    ).body.data!.documents;
  }
  async write(ctx: NhostRequest, title: string) {
    if (typeof title !== 'string' || !title.trim() || title.length > 160)
      throw new BadRequestException();
    return (
      await ctx.client.graphql.request<
        { insert_documents_one: { id: string } },
        { title: string }
      >({
        query:
          'mutation Save($title:String!){insert_documents_one(object:{title:$title}){id}}',
        variables: { title },
      })
    ).body.data!.insert_documents_one;
  }
}

/** Check the configured frontend origin before accepting cookie mutations. */
export function sameOrigin(req: RequestLike) {
  if (
    req.headers.origin !==
    (process.env.FRONTEND_ORIGIN ?? 'https://localhost:3000')
  )
    throw new ForbiddenException();
}
@Controller()
export class Access {
  constructor(
    @InjectNhostConnection() private readonly connection: NhostConnection,
    private readonly health: NhostHealthIndicator,
  ) {}
  @Get('ready')
  async ready() {
    return Promise.all(
      (['auth', 'storage', 'graphql', 'functions'] as const).map((s) =>
        this.health.probe(s, 'default', 3000, '/report'),
      ),
    );
  }
  @Post('login')
  async login(
    @Req() req: RequestLike,
    @Res({ passthrough: true })
    res: { header: (key: string, value: string) => void },
    @Body() input: { email: string; password: string },
  ) {
    sameOrigin(req);
    if (typeof input?.email !== 'string' || typeof input?.password !== 'string')
      throw new BadRequestException();
    const { client } = await this.connection.request(req);
    const { body } = await client.auth.signInEmailPassword({
      email: input.email,
      password: input.password,
    });
    if (!body.session) throw new UnauthorizedException();
    res.header(
      'Set-Cookie',
      sessionCookie('__Host-document', body.session.accessToken, {
        maxAge: body.session.accessTokenExpiresIn,
      }),
    );
    return { id: body.session.user?.id };
  }
}
@Controller('documents')
@UseGuards(NhostAuthGuard)
@NhostRoles('user')
export class DocumentRoutes {
  constructor(private readonly docs: Documents) {}
  @Get() list(@NhostContext() ctx: NhostRequest) {
    return this.docs.list(ctx);
  }
  @Get('me') me(@NhostUserId() id: string) {
    return { id };
  }
  @Post() save(
    @NhostContext() ctx: NhostRequest,
    @Body('title') title: string,
  ) {
    return this.docs.write(ctx, title);
  }
  @Get('private/:id')
  async read(
    @NhostContext() ctx: NhostRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { body } = await ctx.client.storage.getFile(id);
    return new StreamableFile(Readable.from(body.stream()), {
      type: 'application/octet-stream',
      disposition: 'attachment',
    });
  }
  @Get('signed/:id')
  async signed(
    @NhostContext() ctx: NhostRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return (await ctx.client.storage.getFilePresignedURL(id)).body;
  }
  @Post('report')
  @NhostRequireClaims({ canReport: true })
  async report(@NhostContext() ctx: NhostRequest) {
    return (
      await ctx.client.functions.post<{ received: boolean }>('/report', {
        count: (await this.docs.list(ctx)).length,
      })
    ).body;
  }
}
@Controller('hooks')
@UseGuards(NhostWebhookGuard)
export class Deliveries {
  constructor(@InjectNhostAdmin() private readonly admin: NhostClient) {}
  @Post('created')
  @NhostEvent('document_created')
  async created(@Body('id', ParseUUIDPipe) id: string) {
    const { body } = await this.admin.graphql.request({
      query:
        'mutation Receipt($id:String!){insert_deliveries_one(object:{id:$id},on_conflict:{constraint:deliveries_pkey,update_columns:[]}){id}}',
      variables: { id },
    });
    return body.data;
  }
  @Post('validate')
  @NhostAction('validateTitle')
  validate(@Body('input') value: { title?: string }) {
    return {
      valid:
        typeof value?.title === 'string' &&
        value.title.trim().length > 0 &&
        value.title.length <= 160,
    };
  }
}
