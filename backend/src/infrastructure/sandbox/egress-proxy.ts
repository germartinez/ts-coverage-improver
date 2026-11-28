export const EGRESS_ALIAS = 'egress-proxy';
export const EGRESS_PORT = 3128;
export const EGRESS_URL = `http://${EGRESS_ALIAS}:${EGRESS_PORT}`;
export const DEFAULT_REGISTRY_HOSTS = ['registry.npmjs.org', 'registry.yarnpkg.com'];

export const PROXY_ENV: Readonly<Record<string, string>> = {
  HTTPS_PROXY: EGRESS_URL,
  HTTP_PROXY: EGRESS_URL,
  https_proxy: EGRESS_URL,
  http_proxy: EGRESS_URL,
  NO_PROXY: '',
  no_proxy: '',
  npm_config_https_proxy: EGRESS_URL,
  npm_config_proxy: EGRESS_URL,
  npm_config_noproxy: '',
};

export const EGRESS_PROXY_SCRIPT = [
  "const http = require('http');",
  "const net = require('net');",
  "const dns = require('dns').promises;",
  "const allowed = new Set((process.env.ALLOWED_HOSTS || '').split(',').filter(Boolean));",
  'const PRIVATE_V4 = /^(?:0|10|127)\\.|^169\\.254\\.|^192\\.168\\.|^172\\.(?:1[6-9]|2\\d|3[01])\\.|^100\\.(?:6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])\\./;',
  'const isPrivate = (ip) => net.isIPv4(ip) ? PRIVATE_V4.test(ip) : /^(?:::1?$|f[cd]|fe[89ab]|::ffff:)/i.test(ip);',
  "const refuse = (socket, status) => socket.end('HTTP/1.1 ' + status + '\\r\\nConnection: close\\r\\n\\r\\n');",
  'const server = http.createServer((req, res) => { res.writeHead(403); res.end(); });',
  "server.on('connect', async (req, client, head) => {",
  "  client.on('error', () => client.destroy());",
  "  const match = /^([a-z0-9.-]{1,253}):443$/i.exec(req.url || '');",
  '  const host = match && match[1].toLowerCase();',
  "  if (!host || !allowed.has(host)) return refuse(client, '403 Forbidden');",
  '  let address;',
  "  try { address = (await dns.lookup(host)).address; } catch { return refuse(client, '502 Bad Gateway'); }",
  "  if (isPrivate(address)) return refuse(client, '403 Forbidden');",
  '  const upstream = net.connect(443, address, () => {',
  "    client.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n');",
  '    if (head && head.length) upstream.write(head);',
  '    upstream.pipe(client);',
  '    client.pipe(upstream);',
  '  });',
  '  const close = () => { client.destroy(); upstream.destroy(); };',
  "  upstream.on('error', close);",
  "  upstream.on('close', close);",
  "  client.on('close', close);",
  '  upstream.setTimeout(120000, close);',
  '});',
  `server.listen(${EGRESS_PORT});`,
].join('\n');

export function egressNetworkName(id: string): string {
  return `ts-coverage-egress-${id}`;
}

export function egressNetworkArgs(network: string, label: string): string[] {
  return ['network', 'create', '--internal', '--label', label, network];
}

export function egressProxyArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly user: string;
  readonly label: string;
  readonly allowedHosts: readonly string[];
}): string[] {
  return [
    'create',
    '--rm',
    '--init',
    '--name',
    options.name,
    '--label',
    options.label,
    '--network',
    'bridge',
    '--user',
    options.user,
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '64',
    '--memory',
    '256m',
    '--cpus',
    '1',
    '--env',
    `ALLOWED_HOSTS=${options.allowedHosts.join(',')}`,
    options.image,
    'node',
    '-e',
    EGRESS_PROXY_SCRIPT,
  ];
}
