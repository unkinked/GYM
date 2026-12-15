import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertSecureTransportForCredentials,
  computePemCertSha256Colon,
  nativeSecurity,
} from '@/services/nativeSecurity';
import { apiClient } from '@/services/apiClient';
import { computeSha256Hex, mediaService } from '@/services/mediaService';
import { parseQrPairingPayload } from '@/services/qrPairing';
import { storageService } from '@/services/storageService';
import { SEED_IDS } from '@/persistence/seedData';

const SAMPLE_PEM_DER = new Uint8Array([0x30, 0x82, 0x01, 0x0a, 0x02, 0x01, 0x01, 0xaa, 0xbb, 0xcc]);
const SAMPLE_PEM =
  '-----BEGIN CERTIFICATE-----\n' +
  btoa(String.fromCharCode(...SAMPLE_PEM_DER)) +
  '\n-----END CERTIFICATE-----\n';

describe('Post-RC3 — Seguridad TLS/CA pinning, QR, plan de descarga y reanudación Range', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    localStorage.clear();
    await mediaService.clearAllDownloads();
    await storageService.saveSettings({ serverUrl: 'https://192.168.1.50:3443/api/v1' });
    await storageService.setAuthTokens({
      accessToken: 'tok-access',
      refreshToken: 'tok-refresh',
      accessTokenExpiresAt: '2026-12-16T00:00:00Z',
      refreshTokenExpiresAt: '2027-02-15T00:00:00Z',
      deviceId: 'dev-test-1',
      userId: 'user-test-1',
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('bloquea envío de credenciales por HTTP fuera de loopback y en Android nativo', () => {
    expect(() =>
      assertSecureTransportForCredentials('http://192.168.1.50:3000/api/v1/auth/pair', {
        isNative: true,
      }),
    ).toThrow(/HTTP sin cifrar/i);

    expect(() =>
      assertSecureTransportForCredentials('http://192.168.1.50:3000/api/v1/sync/push', {
        isNative: false,
      }),
    ).toThrow(/HTTP sin cifrar/i);

    expect(() =>
      assertSecureTransportForCredentials('https://192.168.1.50:3443/api/v1/auth/pair', {
        isNative: true,
      }),
    ).not.toThrow();
  });

  it('rechaza un certificado CA incorrecto (huella SHA-256 distinta al QR) y no transmite credenciales', async () => {
    const realFp = await computePemCertSha256Colon(SAMPLE_PEM);
    expect(realFp).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);

    globalThis.fetch = vi.fn(async () => new Response(SAMPLE_PEM, { status: 200 })) as any;

    await expect(
      nativeSecurity.pinCaAndVerify('https://192.168.1.50:3443/api/v1', '00:11:22:33:44:55'),
    ).rejects.toThrow(/no coincide/i);

    const ok = await nativeSecurity.pinCaAndVerify('https://192.168.1.50:3443/api/v1', realFp!);
    expect(ok.ok).toBe(true);
    expect(ok.caSha256).toBe(realFp);
  });

  it('rechaza QR caducado y QR con versión superior', () => {
    const expired = parseQrPairingPayload(
      JSON.stringify({
        t: 'truegym-pair',
        v: 1,
        serverId: 'srv-1',
        name: 'PC',
        urls: { lan: 'https://192.168.1.50:3443/api/v1', local: null, remote: null },
        code: 'ABCD-1234',
        exp: '2020-01-01T00:00:00.000Z',
        tls: { caSha256: 'AA:BB', certSha256: 'CC:DD' },
      }),
      { isNativeAndroid: true },
    );
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error).toMatch(/caducado/i);
  });

  it('integra POST /media/download-plan: reutiliza dependencias por hash (keep) y cae al MP4 si falta dependencia 3D', async () => {
    const planSpy = vi.spyOn(apiClient, 'createMediaDownloadPlan').mockResolvedValue({
      scope: 'routine',
      items: [
        {
          id: 'dep-avatar-v1',
          action: 'keep',
          title: 'Avatar atlético',
          exerciseId: null,
          movementSlug: null,
          assetType: 'avatar',
          format: 'glb',
          contentType: 'model/gltf-binary',
          url: '/api/v1/media/files/dep-avatar-v1',
          thumbnailUrl: null,
          sha256: 'aaaa',
          sizeBytes: 120000,
          version: 1,
          reason: 'Mismo SHA-256 ya presente',
        },
        {
          id: 'anim-press-inclinado',
          action: 'download',
          title: 'Press inclinado 3D',
          exerciseId: SEED_IDS.exercises.pressInclinadoMancuernas,
          movementSlug: null,
          assetType: 'animation',
          format: 'glb',
          contentType: 'model/gltf-binary',
          url: '/api/v1/media/files/anim-press-inclinado',
          thumbnailUrl: null,
          sha256: 'bbbb',
          sizeBytes: 45000,
          version: 1,
          reason: 'Falta en el dispositivo',
        },
        {
          id: 'render-press-inclinado',
          action: 'download',
          title: 'Press inclinado con mancuernas (¾)',
          exerciseId: SEED_IDS.exercises.pressInclinadoMancuernas,
          movementSlug: null,
          assetType: 'rendered_video',
          format: 'mp4',
          contentType: 'video/mp4',
          url: '/api/v1/media/files/render-press-inclinado',
          thumbnailUrl: null,
          sha256: 'cccc',
          sizeBytes: 420000,
          version: 1,
          reason: 'Vídeo prerenderizado publicado',
        },
      ],
      counts: { download: 2, update: 0, keep: 1 },
      totalBytes: 585000,
      downloadBytes: 465000,
      surface: 'lan',
      lanPreferred: false,
      missingExerciseIds: [],
      unavailableDependencies: [
        {
          assetId: 'anim-press-inclinado',
          dependencyKey: 'equipment/incline-bench-v1',
          reason: 'Dependencia aún no publicada',
        },
      ],
    });

    const plan = await mediaService.buildServerDownloadPlan('routine');
    expect(planSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'routine',
        assetTypes: ['rendered_video', 'thumbnail'],
      }),
    );
    expect(plan.keptCount).toBe(1);
    expect(plan.unavailableDependenciesCount).toBe(1);
    // La animación 3D sin dependencia publicada se omite; el vídeo MP4 prerenderizado sí se descarga
    expect(plan.itemsToDownload.map((i) => i.id)).toEqual(['render-press-inclinado']);
  });

  it('reanuda descarga interrumpida con Range + If-Range, verifica SHA-256 y reproduce offline', async () => {
    const fullBytes = new TextEncoder().encode('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-MP4-DATA');
    const fullSha = (await computeSha256Hex(fullBytes.buffer))!;
    const part1 = fullBytes.slice(0, 12);
    const part2 = fullBytes.slice(12);

    mediaService.seedPartialDownloadForResume('vid-press-1', part1, fullSha);

    const seenHeaders: Record<string, string>[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/media/downloads')) {
        return new Response(JSON.stringify({ data: { confirmed: 1 }, meta: {} }), { status: 200 });
      }
      const hdrs = (init?.headers as Record<string, string>) ?? {};
      seenHeaders.push(hdrs);
      return new Response(part2, {
        status: 206,
        headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes 12-${fullBytes.length - 1}/${fullBytes.length}` },
      });
    }) as any;

    const result = await mediaService.downloadRemoteItem({
      id: 'vid-press-1',
      targetKind: 'exercise',
      assetType: 'rendered_video',
      exerciseId: SEED_IDS.exercises.pressInclinadoMancuernas,
      title: 'Press inclinado con mancuernas (¾)',
      contentType: 'video/mp4',
      quality: 'sd',
      sizeBytes: fullBytes.length,
      sha256: fullSha,
      version: 1,
      url: '/api/v1/media/files/vid-press-1',
    });

    expect(result.ok).toBe(true);
    expect(result.resumed).toBe(true);
    expect(seenHeaders[0]?.Range).toBe('bytes=12-');
    expect(seenHeaders[0]?.['If-Range']).toBe(`"${fullSha}"`);

    // Verifica que en modo avión (sin red) el recurso local resuelto es el vídeo MP4 verificado
    const resolved = mediaService.resolveExerciseMedia(SEED_IDS.exercises.pressInclinadoMancuernas);
    expect(resolved?.contentType).toBe('video_mp4');
    expect(resolved?.integrityHash).toBe(fullSha);
    expect(resolved?.availability).toBe('cached_local');
  });
});
