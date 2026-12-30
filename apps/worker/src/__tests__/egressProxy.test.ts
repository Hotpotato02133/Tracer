import http from 'node:http';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { startEgressProxy, type ResolveHost } from '../egressProxy.js';

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function startSite(): Promise<number> {
  const site = http.createServer((req, res) => res.end(`${req.headers.host}${req.url}`));
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => site.close());
  return (site.address() as net.AddressInfo).port;
}

async function startProxy(resolveHost?: ResolveHost): Promise<number> {
  const proxy = await startEgressProxy(resolveHost);
  cleanups.push(proxy.close);
  return Number(new URL(proxy.url).port);
}

/** Sends raw bytes and returns everything received until the connection closes. */
function send(port: number, text: string): Promise<string> {
  return new Promise((resolve) => {
    let received = '';
    const socket = net.connect(port, '127.0.0.1', () => socket.write(text));
    socket.on('data', (chunk) => (received += chunk.toString()));
    socket.on('error', () => undefined);
    socket.on('close', () => resolve(received));
  });
}

const get = (url: string) => `GET ${url} HTTP/1.1\r\nHost: public.test\r\nConnection: close\r\n\r\n`;

describe('Egress proxy', () => {
  it('forwards HTTP and CONNECT traffic to the address it resolved', async () => {
    const site = await startSite();
    const proxy = await startProxy(async () => '127.0.0.1');

    expect(await send(proxy, get(`http://public.test:${site}/a?b=1`))).toContain('public.test/a?b=1');
    expect(
      await send(proxy, `CONNECT public.test:${site} HTTP/1.1\r\n\r\n${get('/tunnel')}`),
    ).toContain('public.test/tunnel');
  });

  it('refuses private, loopback, and metadata addresses', async () => {
    const site = await startSite();
    const proxy = await startProxy();
    for (const host of [`127.0.0.1:${site}`, `localhost:${site}`, '169.254.169.254:80', '[::1]:80']) {
      expect(await send(proxy, get(`http://${host}/`))).toBe('');
      expect(await send(proxy, `CONNECT ${host} HTTP/1.1\r\n\r\n`)).toBe('');
    }
  });
});
