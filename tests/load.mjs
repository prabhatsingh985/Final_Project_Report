// Exercise the static build on loopback only. Never send test traffic to a deployed site.
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { Agent, get } from 'node:http';
import { readdirSync, statSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const seconds = Number(process.argv[2] ?? 60);
if (!Number.isInteger(seconds) || seconds < 1 || seconds > 300) throw Error('Use 1–300 seconds.');
const rate = 1700;
const target = seconds * rate;
const assets = readdirSync('dist/_astro');
const paths = [
  '/', '/editor/', '/preview/', '/mark.svg', '/assets/its/its-logo.png', '/assets/its/aktu-logo.png',
  ...assets.map(file => '/_astro/' + file),
  '/js/vendor/pdfjs/pdf.min.js', '/js/vendor/pdfjs/pdf.worker.min.js',
];
const sizes = new Map(paths.map(path => [path, statSync('dist' + path + (path.endsWith('/') ? 'index.html' : '')).size]));
// One guideline PDF and one report preview per ten initial visits.
const visits = Array.from({ length: 10 }, () => [
  '/', '/mark.svg', ...assets.filter(name => !/^(preview\.|paged\.)/.test(name)).map(file => '/_astro/' + file),
]).flat();
const mix = [...visits, ...paths.filter(path => !visits.includes(path))];
const host = '127.0.0.1';
const server = new Worker(new URL('./preview.mjs', import.meta.url));
const [port] = await once(server, 'message');
const agent = new Agent({ keepAlive: true, maxSockets: 96 });
const durations = [];
let sent = 0, errors = 0, inFlight = 0, bytes = 0;

function request(path) {
  const start = performance.now();
  inFlight++;
  let received = 0;
  let finished = false;
  function finish(ok) {
    if (finished) return;
    finished = true;
    inFlight--;
    if (ok) {
      durations.push(performance.now() - start);
      bytes += received;
    } else {
      errors++;
    }
  }
  const req = get({ host, port, path, agent, timeout: 5000 }, res => {
    res.on('data', chunk => { received += chunk.length; });
    res.on('error', () => finish(false));
    res.on('end', () => finish(res.statusCode === 200 && received === sizes.get(path)));
  });
  req.on('timeout', () => req.destroy(new Error('Local request timed out')));
  req.on('error', () => finish(false));
}

try {
  console.log(`Targeting ${target} GETs in ${seconds}s on the local Astro preview.`);
  const start = performance.now();
  while (sent < target) {
    const due = Math.min(target, Math.floor((performance.now() - start) * rate / 1000) + 1);
    while (sent < due && inFlight < agent.maxSockets) request(mix[sent++ % mix.length]);
    await delay(4);
  }
  while (inFlight > 0) await delay(2);
  const elapsed = (performance.now() - start) / 1000;
  durations.sort((a, b) => a - b);
  const rpm = Math.floor(durations.length * 60 / elapsed);
  const p95 = durations[Math.floor(durations.length * .95)];
  console.log({ sent, successful: durations.length, errors, seconds: +elapsed.toFixed(3),
    requestsPerMinute: rpm, p95ms: p95?.toFixed(1), transferredMiB: Math.round(bytes / 2 ** 20) });
  if (errors || rpm < 100000) process.exitCode = 1;
} finally {
  agent.destroy();
  server.postMessage('stop');
}
