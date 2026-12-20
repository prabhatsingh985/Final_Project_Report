// Separate the static server from the load generator's event loop.
import { preview } from 'astro';
import { parentPort } from 'node:worker_threads';

const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
parentPort.postMessage(server.port);
parentPort.once('message', () => server.stop());
