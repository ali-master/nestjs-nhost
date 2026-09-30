import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  NhostModule,
  InjectNhostFunctions,
  type NhostClient,
} from '@usex/nestjs-nhost';
@Injectable()
class ReportJob {
  constructor(
    @InjectNhostFunctions('jobs')
    private readonly api: NhostClient['functions'],
  ) {}
  async run() {
    return (await this.api.post('/report', { kind: 'daily' })).body;
  }
}
@Module({
  imports: [
    NhostModule.forRoot({
      name: 'jobs',
      functionsUrl: process.env.FUNCTIONS_URL ?? 'http://127.0.0.1:13009',
    }),
  ],
  providers: [ReportJob],
})
class Worker {}
const app = await NestFactory.createApplicationContext(Worker);
try {
  console.log(await app.get(ReportJob).run());
} finally {
  await app.close();
}
