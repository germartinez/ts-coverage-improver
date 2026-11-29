export const RELAY_ALIAS = 'ai-gateway';
export const RELAY_PORT = 8080;
export const RELAY_URL = `http://${RELAY_ALIAS}:${RELAY_PORT}`;

const RELAY_SCRIPT = [
  "const net = require('net');",
  'const host = process.env.TARGET_HOST;',
  'const port = Number(process.env.TARGET_PORT);',
  'net',
  '  .createServer((client) => {',
  '    const upstream = net.connect(port, host);',
  '    const close = () => { client.destroy(); upstream.destroy(); };',
  "    for (const socket of [client, upstream]) { socket.on('error', close); socket.on('close', close); }",
  '    client.pipe(upstream).pipe(client);',
  '  })',
  `  .listen(${RELAY_PORT});`,
].join('\n');

export function aiNetworkName(id: string): string {
  return `ts-coverage-ai-${id}`;
}

export function aiNetworkArgs(network: string, label: string): string[] {
  return ['network', 'create', '--internal', '--label', label, network];
}

export function relayContainerArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly user: string;
  readonly label: string;
  readonly targetHost: string;
  readonly targetPort: number;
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
    '--add-host',
    'host.docker.internal:host-gateway',
    '--user',
    options.user,
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '32',
    '--memory',
    '128m',
    '--cpus',
    '0.5',
    '--env',
    `TARGET_HOST=${options.targetHost}`,
    '--env',
    `TARGET_PORT=${options.targetPort}`,
    options.image,
    'node',
    '-e',
    RELAY_SCRIPT,
  ];
}
