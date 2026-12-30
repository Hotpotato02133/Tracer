import http from 'node:http';
import net from 'node:net';
import { validateExternalUrlWithDns } from '@tracer/shared';

export type ResolveHost = (hostname: string) => Promise<string>;

/** Resolves a hostname to a public IP address, or throws if any of its addresses is private. */
const resolvePublicHost: ResolveHost = async (hostname) => {
  const { resolvedAddresses } = await validateExternalUrlWithDns(`http://${hostname}/`);
  return resolvedAddresses.find((ip) => net.isIPv4(ip)) ?? resolvedAddresses[0]!;
};

/**
 * Starts a local proxy that only connects to public addresses. Sending the whole browser through
 * it covers what request interception misses: redirects, WebSockets, service workers, and DNS
 * answers that change between the check and the connection.
 */
export async function startEgressProxy(
  resolveHost: ResolveHost = resolvePublicHost,
): Promise<{ url: string; close: () => Promise<void> }> {
  const sockets = new Set<net.Socket>();
  const track = (socket: net.Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  };

  const server = http.createServer((req, res) => {
    // Dropping the connection makes navigation fail, where an error page would look like content
    const refuse = () => req.socket.destroy();
    void (async () => {
      const target = new URL(req.url ?? '');
      const address = await resolveHost(target.hostname);
      const headers = { ...req.headers };
      delete headers['proxy-connection'];
      const upstream = http.request(
        {
          host: address,
          port: target.port || 80,
          method: req.method,
          path: `${target.pathname}${target.search}`,
          headers,
        },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.on('error', refuse);
          upstreamRes.pipe(res);
        },
      );
      upstream.on('error', refuse);
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
    })().catch(refuse);
  });

  server.on('connection', track);
  server.on('connect', (req: http.IncomingMessage, client: net.Socket, head: Buffer) => {
    client.on('error', () => client.destroy());
    void (async () => {
      const target = new URL(`https://${req.url ?? ''}`);
      const address = await resolveHost(target.hostname);
      const upstream = net.connect(Number(target.port || 443), address);
      track(upstream);
      upstream.on('error', () => client.destroy());
      upstream.on('close', () => client.destroy());
      client.on('close', () => upstream.destroy());
      upstream.on('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
    })().catch(() => client.destroy());
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  return {
    url: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        for (const socket of sockets) socket.destroy();
      }),
  };
}
