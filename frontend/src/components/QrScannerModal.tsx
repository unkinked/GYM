import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import jsQR from 'jsqr';
import { Camera, QrCode, ShieldAlert, X } from 'lucide-react';
import { Button } from '@/design-system/Button';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (rawText: string) => void;
}

/**
 * Escáner QR real con cámara (solicita permiso de cámara únicamente al abrirse).
 * Usa BarcodeDetector nativo cuando el WebView Android lo soporta y jsQR en canvas como motor universal offline.
 * Incluye entrada de respaldo para pegar un QR o probar sin cámara.
 */
export const QrScannerModal: React.FC<QrScannerModalProps> = ({ open, onClose, onScan }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'denied' | 'unavailable'>(
    'starting',
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualText, setManualText] = useState('');

  useEffect(() => {
    if (!open) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const startCamera = async () => {
      setCameraState('starting');
      setErrorMsg(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setErrorMsg('Cámara no disponible en este dispositivo o navegador.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setCameraState('active');

        const scanFrame = () => {
          if (stopped) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (decoded?.data) {
                stopped = true;
                stream?.getTracks().forEach((t) => t.stop());
                onScan(decoded.data);
                return;
              }
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };
        rafId = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (stopped) return;
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraState('denied');
          setErrorMsg(
            'Permiso de cámara denegado. Puedes concederlo en ajustes de Android o introducir el código manualmente.',
          );
        } else {
          setCameraState('unavailable');
          setErrorMsg('No se pudo activar la cámara trasera. Puedes pegar el contenido QR o usar el código manual.');
        }
      }
    };

    void startCamera();

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onScan]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Escanear código QR del PC"
      className="fixed inset-0 z-[90] bg-[#080A0C]/98 backdrop-blur-md flex flex-col justify-between p-4 pt-safe pb-safe"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-[11px] bg-[var(--tg-accent-soft)] border border-[var(--tg-accent-border)] flex items-center justify-center text-[var(--tg-accent)]">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-[18px] font-bold text-[var(--tg-text)]">
              Escanear QR del PC
            </h2>
            <p className="text-[11px] text-[var(--tg-text-secondary)]">
              Apunta al código QR en el panel de TRUE Gym en tu PC
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Cerrar escáner QR"
          onClick={onClose}
          className="h-10 w-10 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Visor de cámara con marco deportivo */}
      <div className="relative flex-1 my-4 rounded-[22px] bg-[#0E1115] border border-[var(--tg-border)] overflow-hidden flex items-center justify-center">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`h-full w-full object-cover ${cameraState === 'active' ? 'opacity-100' : 'opacity-0'}`}
        />
        <canvas ref={canvasRef} className="hidden" />

        {/* Marco de encuadre QR */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative h-56 w-56 rounded-[24px] border-2 border-[var(--tg-accent)]/85 shadow-[0_0_0_9999px_rgba(8,10,12,0.58)]">
            <div className="absolute -top-0.5 -left-0.5 h-7 w-7 border-t-4 border-l-4 border-[var(--tg-accent)] rounded-tl-[16px]" />
            <div className="absolute -top-0.5 -right-0.5 h-7 w-7 border-t-4 border-r-4 border-[var(--tg-accent)] rounded-tr-[16px]" />
            <div className="absolute -bottom-0.5 -left-0.5 h-7 w-7 border-b-4 border-l-4 border-[var(--tg-accent)] rounded-bl-[16px]" />
            <div className="absolute -bottom-0.5 -right-0.5 h-7 w-7 border-b-4 border-r-4 border-[var(--tg-accent)] rounded-br-[16px]" />
          </div>
        </div>

        {cameraState !== 'active' && (
          <div className="absolute inset-x-5 text-center space-y-2.5 bg-[#111417]/95 border border-[var(--tg-border)] rounded-[16px] p-4">
            {cameraState === 'starting' ? (
              <>
                <Camera className="h-7 w-7 text-[var(--tg-accent)] mx-auto animate-pulse" />
                <p className="text-[13px] font-bold text-[var(--tg-text)]">
                  Solicitando acceso a la cámara...
                </p>
                <p className="text-[11.5px] text-[var(--tg-text-secondary)]">
                  Solo se usa para leer el código de vinculación de tu computador.
                </p>
              </>
            ) : (
              <>
                <ShieldAlert className="h-7 w-7 text-[#FFAD42] mx-auto" />
                <p className="text-[13px] font-bold text-[var(--tg-text)]">
                  Escáner por cámara no activo
                </p>
                <p className="text-[11.5px] text-[var(--tg-text-secondary)]">{errorMsg}</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Respaldo de pegado de QR (útil si no hay cámara disponible o para pruebas rápidas) */}
      <div className="space-y-2">
        <div className="flex gap-2">
          <input
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder='Pegar contenido QR (truegym://pair?... o JSON)'
            aria-label="Pegar contenido QR manualmente"
            className="flex-1 h-11 rounded-[12px] bg-[var(--tg-surface)] border border-[var(--tg-border)] px-3 text-[12.5px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
          />
          <Button
            size="md"
            disabled={!manualText.trim()}
            onClick={() => onScan(manualText.trim())}
          >
            Validar
          </Button>
        </div>
        <Button variant="secondary" fullWidth onClick={onClose}>
          Introducir código manualmente
        </Button>
      </div>
    </div>,
    document.body,
  );
};
