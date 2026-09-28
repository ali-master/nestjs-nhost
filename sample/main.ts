import 'reflect-metadata';
import { createApp } from './app.js';
const app = await createApp(process.argv.includes('--fastify'));
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
console.log('Listening on', await app.getUrl());
