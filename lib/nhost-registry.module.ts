import { Module } from '@nestjs/common';

import { NhostRegistry } from './services/nhost-registry.service.js';

/** Share only the registry across module imports. */
@Module({ providers: [NhostRegistry], exports: [NhostRegistry] })
export class NhostRegistryModule {}
