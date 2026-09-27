import {
  BadRequestException,
  Controller,
  Post,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { FastifyRequest } from 'fastify';
import { NhostAuthGuard, NhostContext } from '@usex/nestjs-nhost/auth';
import type { NhostRequest } from '@usex/nestjs-nhost';
import { uploadFile } from '@usex/nestjs-nhost/storage';

export const limits = { files: 3, fileSize: 2 * 1024 * 1024 };
/** Limit file count and bytes in both parsers before forwarding. */
async function send(ctx: NhostRequest, files: File[]) {
  if (!files.length) throw new BadRequestException();
  return (
    await ctx.client.storage.uploadFiles({
      'file[]': files,
      'bucket-id': 'default',
    })
  ).body.processedFiles;
}
@Controller('files')
@UseGuards(NhostAuthGuard)
export class ExpressUpload {
  @Post()
  @UseInterceptors(FilesInterceptor('files', limits.files, { limits }))
  async upload(
    @NhostContext() ctx: NhostRequest,
    @UploadedFiles()
    items: { buffer: Buffer; originalname: string; mimetype: string }[],
  ) {
    return send(
      ctx,
      await Promise.all(
        items.map((item) =>
          uploadFile(
            item.buffer,
            item.originalname,
            limits.fileSize,
            item.mimetype,
          ),
        ),
      ),
    );
  }
}
@Controller('files')
@UseGuards(NhostAuthGuard)
export class FastifyUpload {
  @Post()
  async upload(@NhostContext() ctx: NhostRequest, @Req() req: FastifyRequest) {
    const files: File[] = [];
    for await (const part of req.files())
      files.push(
        await uploadFile(
          part.file,
          part.filename,
          limits.fileSize,
          part.mimetype,
        ),
      );
    return send(ctx, files);
  }
}
