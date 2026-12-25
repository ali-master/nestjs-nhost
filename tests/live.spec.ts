import { expect, it } from 'vitest';
import { NhostConnection } from '../lib/index.js';
import { Readable } from 'node:stream';
import { uploadStream, downloadStream } from '../lib/storage/index.js';
import { memory } from './fixtures/session-store.js';
import { randomUUID } from 'node:crypto';
import { uploadFile } from '../lib/utils/nhost-upload.util.js';

const env = process.env;
const base = (port: string | undefined, fallback: number) =>
  'http://127.0.0.1:' + (port ?? fallback);

it.runIf(env.NHOST_LOCAL === '1')(
  'runs real signup, owner-only data, private files, role checks, functions and rotation',
  async () => {
    const options = {
      authUrl: base(env.AUTH_PORT, 24009) + '/v1',
      storageUrl: base(env.STORAGE_PORT, 25009) + '/v1',
      graphqlUrl: base(env.GRAPH_PORT, 28089) + '/v1/graphql',
      functionsUrl: base(env.FUNCTIONS_PORT, 23009),
      admin: { adminSecret: env.LOCAL_ADMIN! },
      jwt: { key: Buffer.from(env.LOCAL_JWT!), algorithms: ['HS256'] },
    };
    const connection = await NhostConnection.connect('local', options);
    const signup = async () => {
      const { client } = await connection.request({ headers: {} });
      const credentials = {
        email: randomUUID() + '@example.com',
        password: randomUUID(),
      };
      await client.auth.signUpEmailPassword(credentials);
      await client.auth.signInEmailPassword(credentials);
      const session = client.getUserSession()!;
      const scoped = await connection.request({
        headers: { authorization: 'Bearer ' + session.accessToken },
      });
      return { ...scoped, session };
    };
    const a = await signup(),
      b = await signup();
    expect(a.user?.id).toBe(a.session.user?.id);
    const title = randomUUID();
    const inserted = await a.client.graphql.request<{
      insert_documents_one: { id: string };
    }>({
      query:
        'mutation Write($title: String!) { insert_documents_one(object:{title:$title}) { id } }',
      variables: { title },
    });
    const id = inserted.body.data!.insert_documents_one.id;
    const query = {
      query: 'query Read($id:uuid!){ documents_by_pk(id:$id){ title } }',
      variables: { id },
    };
    expect((await a.client.graphql.request(query)).body.data).toEqual({
      documents_by_pk: { title },
    });
    expect((await b.client.graphql.request(query)).body.data).toEqual({
      documents_by_pk: null,
    });
    const streamed = await uploadStream(
      a,
      Readable.from([Buffer.from(title)]),
      {
        bucket: 'default',
        type: 'text/plain',
        maxBytes: 1024,
        name: 'stream.txt',
      },
    );
    const streamedId = streamed.processedFiles![0]!.id;
    try {
      expect(await (await downloadStream(a, streamedId)).text()).toBe(title);
      await expect(downloadStream(b, streamedId)).rejects.toThrow();
    } finally {
      await connection.admin().storage.deleteFile(streamedId);
    }
    const file = await uploadFile(
      Buffer.from(title),
      'test.txt',
      100,
      'text/plain',
    );
    const uploaded = await a.client.storage.uploadFiles({ 'file[]': [file] });
    const fileId = uploaded.body.processedFiles[0]!.id;
    try {
      expect(await (await a.client.storage.getFile(fileId)).body.text()).toBe(
        title,
      );
      await expect(b.client.storage.getFile(fileId)).rejects.toBeDefined();
      const signed = await a.client.storage.getFilePresignedURL(fileId);
      expect(await (await fetch(signed.body.url)).text()).toBe(title);
    } finally {
      await connection.admin().storage.deleteFile(fileId);
    }
    expect(
      (await a.client.functions.post('/report', { id })).body,
    ).toMatchObject({ received: true, authenticated: true });
    const store = memory();
    const managed = await NhostConnection.connect('session-root', {
      ...options,
      session: {
        store,
        ttlMs: 120000,
        refreshThreshold: 86400,
        resolve: (req) => req.headers.sid as string,
      },
    });
    const sid = await managed.sessions().create(b.session);
    const refreshed = await managed.request({ headers: { sid } });
    expect(refreshed.user?.id).toBe(b.user?.id);
    expect(refreshed.session?.refreshToken).toBeTruthy();
    expect(refreshed.session!.refreshToken).not.toBe(b.session.refreshToken);
    await managed.sessions().revoke(sid);
    await expect(managed.request({ headers: { sid } })).rejects.toMatchObject({
      code: 'session',
    });
    await refreshed.client.auth.signOut({
      refreshToken: refreshed.session!.refreshToken,
    });
    await managed.onModuleDestroy();
    const rotated = await connection.rotate(a.session.refreshToken);
    expect(rotated.refreshToken !== a.session.refreshToken).toBe(true);
    await a.client.auth.signOut({ refreshToken: rotated.refreshToken });
    await connection.admin().graphql.request({
      query:
        'mutation Delete($id:uuid!){ delete_documents_by_pk(id:$id){ id } }',
      variables: { id },
    });
    await connection.onModuleDestroy();
  },
  45000,
);

it.runIf(env.NHOST_CLOUD === '1')(
  'checks an explicitly selected cloud project without writes',
  async () => {
    if (!env.NHOST_SUBDOMAIN || !env.NHOST_REGION)
      throw Error('Set NHOST_SUBDOMAIN and NHOST_REGION');
    const { client } = await NhostConnection.connect('cloud', {
      subdomain: env.NHOST_SUBDOMAIN,
      region: env.NHOST_REGION,
      timeoutMs: 5000,
    });
    expect((await client.auth.healthCheckGet()).status).toBe(200);
    expect(
      (await client.graphql.request({ query: '{ __typename }' })).body.data,
    ).toBeDefined();
  },
);
