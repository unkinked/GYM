/** El PC arranca antes que el Wi-Fi: la dirección LAN se vuelve a detectar sin reiniciar (INFORME_QA, sección 4). */
import type * as Os from 'node:os';
import { expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';

const net = vi.hoisted(() => ({ ifaces: {} as Record<string, unknown[]>, powershell: 0 }));
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof Os>()), platform: () => 'win32', networkInterfaces: () => net.ifaces }));
vi.mock('node:child_process', () => ({ execFileSync: () => { net.powershell++; return ''; } }));

it('sin red no queda fijado; al aparecer el Wi-Fi se detecta y luego se conserva', async () => {
  const { detectLan } = await import('../src/modules/server-host.js');
  const cfg = loadConfig({ DATABASE_PATH: ':memory:', LAN_HOST: '' });
  expect(detectLan(cfg, true)).toBeNull();
  expect(detectLan(cfg)).toBeNull();
  expect(net.powershell).toBe(1); // sin adaptador no se relanza PowerShell en cada petición
  net.ifaces = { 'Wi-Fi': [{ family: 'IPv4', internal: false, address: '192.168.50.7', cidr: '192.168.50.7/24' }] };
  expect(detectLan(cfg)).toMatchObject({ address: '192.168.50.7', prefixLength: 24 });
  net.ifaces = {};
  expect(detectLan(cfg)?.address).toBe('192.168.50.7');
});
