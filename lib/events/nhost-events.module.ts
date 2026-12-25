import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { NhostHandlerRegistry } from './nhost-handler-registry.service.js';
@Module({
  imports: [DiscoveryModule],
  providers: [NhostHandlerRegistry],
  exports: [NhostHandlerRegistry],
})
export class NhostEventsModule {}
