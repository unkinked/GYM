/**
 * RC3 — Este PC como servidor de TRUE Gym: identidad, clave de administración, detección de red y TLS local.
 *
 * - La identidad (serverId) es pública: identifica al servidor en el QR y en /server/info.
 * - La clave de administración y las claves privadas TLS nunca se sirven ni se registran en logs.
 * - El TLS usa una CA local propia (generada en este PC con OpenSSL) y un certificado de servidor con
 *   SAN = IP LAN detectada + localhost. El cliente verifica la identidad por la huella SHA-256 que viaja en el QR.
 */
import { execFileSync } from 'node:child_process';
import { X509Certificate, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname, networkInterfaces, platform, release } from 'node:os';
import { join, resolve } from 'node:path';
import type { Config } from '../config.js';

// ------------------------------------------------------------------ Identidad y clave de administración
export interface ServerIdentity { serverId: string; createdAt: string }

export function serverDir(cfg: Config): string {
  const d = resolve(cfg.SERVER_DATA_DIR);
  mkdirSync(d, { recursive: true });
  return d;
}

export function loadIdentity(cfg: Config): ServerIdentity {
  const f = join(serverDir(cfg), 'identity.json');
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8')) as ServerIdentity;
  const id: ServerIdentity = { serverId: randomUUID(), createdAt: new Date().toISOString() };
  writeFileSync(f, JSON.stringify(id, null, 2));
  return id;
}

export function serverName(cfg: Config): string {
  return cfg.SERVER_NAME || `TRUE Gym (${hostname()})`;
}

/** Clave de administración del panel local (32 bytes aleatorios). Sólo se lee desde este PC. */
export function adminKey(cfg: Config): string {
  const f = join(serverDir(cfg), 'admin.key');
  if (!existsSync(f)) {
    writeFileSync(f, randomBytes(32).toString('base64url'), { mode: 0o600 });
    try { chmodSync(f, 0o600); } catch { /* Windows: permisos heredados del perfil del usuario */ }
  }
  return readFileSync(f, 'utf8').trim();
}

export function checkAdminKey(cfg: Config, given: string | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(adminKey(cfg));
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ------------------------------------------------------------------ Red
export interface LanAddress { address: string; prefixLength: number; interfaceName: string; description: string | null; gateway: string | null; profile: string | null; source: 'config' | 'windows' | 'heuristic' }

const VIRTUAL = /(vEthernet|Hyper-V|WSL|VirtualBox|VMware|Virtual|Loopback|Tailscale|ZeroTier|Hamachi|VPN|TAP-|TUN|WireGuard|Docker|Bluetooth|Npcap|Teredo|isatap)/i;
const isPrivate = (ip: string) => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

let cachedLan: LanAddress | null | undefined;

/** Detecta la IPv4 LAN real: adaptador físico conectado, con puerta de enlace y dirección privada. */
export function detectLan(cfg: Config, refresh = false): LanAddress | null {
  // «Sin red» no se da por definitivo (el PC pudo arrancar antes que el Wi-Fi): se vuelve a detectar en cuanto aparece un adaptador
  if (cachedLan !== undefined && !refresh && (cachedLan || !lanFromInterfaces())) return cachedLan;
  if (cfg.LAN_HOST) {
    cachedLan = { address: cfg.LAN_HOST, prefixLength: prefixOf(cfg.LAN_HOST) ?? 24, interfaceName: 'config', description: null, gateway: null, profile: null, source: 'config' };
    return cachedLan;
  }
  if (platform() === 'win32') {
    try {
      const ps = `Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object { [pscustomobject]@{ alias=$_.InterfaceAlias; desc=$_.NetAdapter.InterfaceDescription; ip=@($_.IPv4Address)[0].IPAddress; prefix=@($_.IPv4Address)[0].PrefixLength; gw=@($_.IPv4DefaultGateway)[0].NextHop; profile=[string]$_.NetProfile.NetworkCategory } } | ConvertTo-Json -Compress`;
      const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 15000, windowsHide: true }).trim();
      const list = (raw ? [JSON.parse(raw)].flat() : []) as Array<{ alias: string; desc: string; ip: string; prefix: number; gw: string; profile: string }>;
      const good = list.filter((x) => x.ip && isPrivate(x.ip) && !VIRTUAL.test(`${x.alias} ${x.desc}`));
      const pick = good.find((x) => x.profile === 'Private') ?? good[0];
      if (pick) {
        cachedLan = { address: pick.ip, prefixLength: Number(pick.prefix), interfaceName: pick.alias, description: pick.desc, gateway: pick.gw, profile: pick.profile, source: 'windows' };
        return cachedLan;
      }
    } catch { /* se recurre a la heurística */ }
  }
  cachedLan = lanFromInterfaces();
  return cachedLan;
}

/** Heurística sin PowerShell: primer adaptador no virtual con IPv4 privada. */
function lanFromInterfaces(): LanAddress | null {
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && isPrivate(a.address)) {
        return { address: a.address, prefixLength: Number(a.cidr?.split('/')[1] ?? 24), interfaceName: name, description: null, gateway: null, profile: null, source: 'heuristic' };
      }
    }
  }
  return null;
}

function prefixOf(ip: string): number | null {
  for (const addrs of Object.values(networkInterfaces())) for (const a of addrs ?? []) if (a.address === ip && a.cidr) return Number(a.cidr.split('/')[1]);
  return null;
}

const ipToInt = (ip: string) => ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
/** ¿La IP remota pertenece a la subred LAN del servidor (o es este mismo equipo)? */
export function inSubnet(remote: string, lan: LanAddress): boolean {
  const ip = remote.replace(/^::ffff:/, '');
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false;
  const mask = lan.prefixLength === 0 ? 0 : (0xffffffff << (32 - lan.prefixLength)) >>> 0;
  return (ipToInt(ip) & mask) === (ipToInt(lan.address) & mask);
}

export function hostInfo() {
  return { hostname: hostname(), platform: platform(), osRelease: release(), node: process.version };
}

// ------------------------------------------------------------------ TLS local
export interface TlsMaterial { key: Buffer; cert: Buffer; ca: Buffer; certSha256: string; caSha256: string; sans: string[]; validTo: string }

function findOpenssl(cfg: Config): string {
  if (cfg.OPENSSL_PATH) return cfg.OPENSSL_PATH;
  const candidates = [
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Git', 'mingw64', 'bin', 'openssl.exe'),
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Git', 'usr', 'bin', 'openssl.exe'),
    'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe',
    'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
  ];
  return candidates.find((c) => existsSync(c)) ?? 'openssl';
}

const fp = (pem: Buffer) => new X509Certificate(pem).fingerprint256;

/**
 * Carga o genera CA local + certificado del servidor. Se regenera sólo el certificado del servidor
 * (no la CA) si la IP LAN cambió o está por caducar, de modo que un teléfono que confía en la CA sigue funcionando.
 */
export function ensureTls(cfg: Config, lanIp: string | null): TlsMaterial {
  const dir = join(serverDir(cfg), 'tls');
  mkdirSync(dir, { recursive: true });
  const f = (n: string) => join(dir, n);
  const ossl = findOpenssl(cfg);
  const run = (args: string[]) => execFileSync(ossl, args, { stdio: 'pipe', windowsHide: true, env: { ...process.env, MSYS_NO_PATHCONV: '1', OPENSSL_CONF: '' } });

  if (!existsSync(f('ca.key')) || !existsSync(f('ca.crt'))) {
    run(['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.crt'), '-days', '3650',
      '-subj', '/CN=TRUE Gym Local CA/O=TRUE Gym (personal)', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
  }
  const sans = ['DNS:localhost', 'IP:127.0.0.1', ...(lanIp ? [`IP:${lanIp}`] : []), `DNS:${hostname().toLowerCase()}`];
  let needServer = !existsSync(f('server.key')) || !existsSync(f('server.crt'));
  if (!needServer) {
    const c = new X509Certificate(readFileSync(f('server.crt')));
    const has = (c.subjectAltName ?? '').replace(/IP Address:/g, 'IP:');
    const expiresSoon = Date.parse(c.validTo) - Date.now() < 30 * 86400000;
    needServer = expiresSoon || sans.some((s) => !has.includes(s.replace('DNS:', 'DNS:')));
  }
  if (needServer) {
    writeFileSync(f('server.ext'), [
      'basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature,keyEncipherment', 'extendedKeyUsage=serverAuth', `subjectAltName=${sans.join(',')}`,
    ].join('\n'));
    run(['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', f('server.key'), '-out', f('server.csr'), '-subj', `/CN=${lanIp ?? 'localhost'}/O=TRUE Gym (personal)`]);
    run(['x509', '-req', '-in', f('server.csr'), '-CA', f('ca.crt'), '-CAkey', f('ca.key'), '-CAcreateserial', '-out', f('server.crt'), '-days', '825', '-sha256', '-extfile', f('server.ext')]);
  }
  const cert = readFileSync(f('server.crt'));
  const ca = readFileSync(f('ca.crt'));
  return { key: readFileSync(f('server.key')), cert, ca, certSha256: fp(cert), caSha256: fp(ca), sans, validTo: new X509Certificate(cert).validTo };
}

/** Sólo material público (certificados), sin generar nada. */
export function publicTls(cfg: Config): { certSha256: string; caSha256: string; caPem: string; validTo: string } | null {
  const dir = join(serverDir(cfg), 'tls');
  if (!existsSync(join(dir, 'server.crt')) || !existsSync(join(dir, 'ca.crt'))) return null;
  const cert = readFileSync(join(dir, 'server.crt'));
  const ca = readFileSync(join(dir, 'ca.crt'));
  return { certSha256: fp(cert), caSha256: fp(ca), caPem: ca.toString('utf8'), validTo: new X509Certificate(cert).validTo };
}
