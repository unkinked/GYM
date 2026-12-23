import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Button } from '@/design-system/Button';
import { Input } from '@/design-system/Input';
import { ApiClientError, apiClient } from '@/services/apiClient';
import { classifyServerUrl, validateServerUrl } from '@/services/qrPairing';
import { storageService } from '@/services/storageService';
import { useAppStore } from '@/state/useAppStore';

/** Dirección del servidor incluida al generar la APK (VITE_SERVER_URL). No está en el repositorio, que es público. */
const BUILT_IN_SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? '';

/** Entrar con el usuario y la contraseña que da quien administra el servidor. */
export const AccountSignIn: React.FC<{ onSignedIn: () => void | Promise<void> }> = ({ onSignedIn }) => {
  const { settings, updateSettings } = useAppStore();
  const [server, setServer] = useState(() => {
    const saved = classifyServerUrl(settings.serverUrl) === 'localhost' ? '' : settings.serverUrl;
    return saved || BUILT_IN_SERVER;
  });
  const [showServer, setShowServer] = useState(!server);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const check = validateServerUrl(server);
    if (!check.ok) {
      setShowServer(true);
      setError(check.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const info = await apiClient.probeServerInfo(check.normalizedUrl);
      await updateSettings({ serverUrl: check.normalizedUrl });
      await storageService.setPinnedServer({
        serverId: info.serverId ?? null,
        serverName: info.name || 'Servidor TRUE Gym',
        serverUrl: check.normalizedUrl,
        remoteUrl: null,
        caSha256: info.tls?.caSha256 ?? null,
        certSha256: null,
        pinnedAt: new Date().toISOString(),
      });
      await apiClient.signIn({
        username: username.trim(),
        password,
        deviceId: await storageService.getDeviceId(),
        deviceName: Capacitor.isNativePlatform() ? 'TRUE Gym Android' : 'TRUE Gym web',
        platform: Capacitor.isNativePlatform() ? 'android' : 'web',
      });
      setPassword('');
      await onSignedIn();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'No se pudo iniciar sesión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={(e) => void submit(e)}>
      <Input label="Usuario" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        value={username} onChange={(e) => setUsername(e.target.value)} />
      <Input label="Contraseña" type={visible ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none"
        value={password} onChange={(e) => setPassword(e.target.value)} />
      <label className="flex min-h-10 items-center gap-2 text-[13px] text-[var(--tg-text-secondary)] cursor-pointer">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} className="h-4 w-4 accent-[var(--tg-accent)]" />
        Mostrar contraseña
      </label>
      {showServer ? (
        <Input label="Dirección del servidor" inputMode="url" autoCapitalize="none" placeholder="https://mi-pc.ejemplo.ts.net"
          value={server} onChange={(e) => setServer(e.target.value)} hint="Te la da la persona que administra el servidor." />
      ) : (
        <button type="button" className="min-h-10 text-[12px] text-[var(--tg-text-secondary)] underline cursor-pointer" onClick={() => setShowServer(true)}>
          Usar otro servidor
        </button>
      )}
      {error && <p role="alert" className="text-[13px] text-[#FF5C65]">{error}</p>}
      <Button type="submit" size="lg" fullWidth loading={busy} disabled={!username.trim() || !password}>Iniciar sesión</Button>
      <p className="text-[12px] text-[var(--tg-text-secondary)]">¿La olvidaste? Quien administra el servidor puede ponerte otra.</p>
    </form>
  );
};
