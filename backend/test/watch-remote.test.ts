/**
 * Watch-TrueGym.ps1 con REMOTE_ENABLED=false (INFORME_QA, sección 4).
 * No se ejecuta el script: se extraen sus funciones con el analizador de PowerShell y se prueban con sustitutos.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WATCH = resolve(import.meta.dirname, '../../server-tools/Watch-TrueGym.ps1');

describe('supervisor con el acceso remoto apagado', () => {
  it('termina antes de tocar Tailscale o Funnel', () => {
    const src = readFileSync(WATCH, 'utf8');
    const guard = src.search(/^if \(!\(Test-TgRemoteEnabled\)\) \{.*return \}/m);
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(src.indexOf('tailscale.exe'));
  });

  it.skipIf(process.platform !== 'win32')('sólo consulta el puerto remoto si REMOTE_ENABLED=true', () => {
    const run = (env: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'tg-watch-'));
      writeFileSync(join(dir, '.env'), env);
      const ps = `$ast = [Management.Automation.Language.Parser]::ParseFile('${WATCH}', [ref]$null, [ref]$null)
        $ast.FindAll({ $args[0] -is [Management.Automation.Language.FunctionDefinitionAst] -and $args[0].Name -in 'Test-TgRemoteEnabled','Test-TgListeners' }, $true) | ForEach-Object { Invoke-Expression $_.Extent.Text }
        $script:TgBackend = '${dir}'; $script:asked = $false
        function Test-TgHealth { $true }
        function Invoke-RestMethod { $script:asked = $true; throw 'sin respuesta' }
        $healthy = Test-TgListeners
        "sano=$healthy consultado=$($script:asked)"`;
      return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', env: { ...process.env, REMOTE_ENABLED: '' } }).trim();
    };
    expect(run('PORT=3000\nREMOTE_ENABLED=false\n')).toBe('sano=True consultado=False');
    expect(run('PORT=3000\n')).toBe('sano=True consultado=False');
    expect(run('REMOTE_ENABLED=true\n')).toBe('sano=False consultado=True');
  }, 60_000);
});
