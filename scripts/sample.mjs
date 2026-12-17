import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createApp } from '../sample/dist/app.js';
import { createNhostClient } from '@nhost/nhost-js';
import { randomUUID } from 'node:crypto';
const { LOCAL_WEBHOOK, AUTH_PORT } = process.env;
const client = createNhostClient({
  authUrl: 'http://127.0.0.1:' + AUTH_PORT + '/v1',
});
const credentials = {
  email: randomUUID() + '@example.com',
  password: randomUUID(),
};
const {
  body: { session },
} = await client.auth.signUpEmailPassword(credentials);
const headers = { authorization: 'Bearer ' + session.accessToken };
for (const fastify of [false, true]) {
  const app = await createApp(fastify);
  try {
    await app.listen(0, '127.0.0.1');
    const url = await app.getUrl();
    const request = async (path, init = {}, status = 200) => {
      const response = await fetch(url + path, init);
      assert.equal(response.status, status, path + ' HTTP ' + response.status);
      return response;
    };
    const json = (body, extra = headers) => ({
      method: 'POST',
      headers: { ...extra, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const ready = await (await request('/ready')).json();
    assert.equal(
      ready.filter((item) => Object.values(item)[0].status === 'up').length,
      4,
    );
    await request('/documents', {}, 401);
    await request(
      '/documents',
      { headers: { ...headers, 'x-project': 'missing' } },
      404,
    );
    const denied = await (
      await request('/graphql', json({ query: '{ titles }' }, {}))
    ).json();
    assert.ok(denied.errors?.length && !denied.data?.titles);
    await request('/documents/report', json({}), 403);
    const login = await request(
      '/login',
      json(credentials, { origin: 'https://localhost:3000' }),
      201,
    );
    const cookie = login.headers.get('set-cookie').split(';')[0];
    await request('/documents', { headers: { cookie } });
    await request('/documents', json({ title: 'cross-site' }, { cookie }), 403);
    const title = randomUUID();
    await request('/documents', json({ title }), 201);
    const result = await (
      await request('/graphql', json({ query: '{ titles }' }))
    ).json();
    assert.ok(
      result.data?.titles.includes(title),
      'resolver returned no document',
    );
    const form = new FormData();
    for (const name of ['a', 'b'])
      form.append('files', new Blob([title]), name + '.txt');
    const files = await (
      await request('/files', { method: 'POST', headers, body: form }, 201)
    ).json();
    assert.equal(files.length, 2);
    for (const file of files) {
      assert.equal(
        await (
          await request('/documents/private/' + file.id, { headers })
        ).text(),
        title,
      );
      await request('/documents/signed/' + file.id, { headers });
    }
    const action = { action: { name: 'validateTitle' }, input: { title } };
    await request('/hooks/validate', json(action, {}), 401);
    const secret = { 'x-webhook-secret': LOCAL_WEBHOOK };
    await request('/hooks/validate', json(action, secret), 201);
    const delivery = {
      id: randomUUID(),
      trigger: { name: 'document_created' },
    };
    for (let i = 0; i < 2; i++)
      await request('/hooks/created', json(delivery, secret), 201);
    console.log(
      fastify ? 'Fastify + Mercurius passed' : 'Express + Apollo passed',
    );
  } finally {
    await app.close();
  }
}
