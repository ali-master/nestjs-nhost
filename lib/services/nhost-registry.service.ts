import { Injectable } from '@nestjs/common';

import { check } from '../utils/nhost-error.util.js';
import { NhostError } from '../errors/nhost.error.js';
import type { NhostConnection } from './nhost-connection.service.js';

/** Application-local registry shared by root and feature imports. */
@Injectable()
export class NhostRegistry {
  #projects = new Map<string, NhostConnection>();
  /** Prevent ambiguous provider resolution. */
  add(connection: NhostConnection) {
    check(
      !this.#projects.has(connection.name),
      'Each Nhost root must have a unique name',
    );
    this.#projects.set(connection.name, connection);
  }
  /** Fail closed on missing connections, including misspelled tenant names. */
  get(name = 'default') {
    const project = this.#projects.get(name);
    if (!project) throw new NhostError('connection');
    return project;
  }
  /** List names only. */
  names() {
    return [...this.#projects.keys()];
  }
  /** Release registry references on shutdown. */
  onModuleDestroy() {
    this.#projects.clear();
  }
}
