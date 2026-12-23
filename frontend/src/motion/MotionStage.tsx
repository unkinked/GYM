import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { MotionScene } from './scene';
import { getMotion, type Motion } from './motions';

export interface MotionStageHandle {
  /** Salta a un instante del ciclo (0–1) y lo deja dibujado. */
  seek(t: number): void;
  step(delta: number): void;
  /** Primer instante de la segunda mitad del gesto: la posición final. */
  end(): void;
}
interface MotionStageProps {
  motionKey: string;
  label: string;
  primarySlugs: string[];
  secondarySlugs?: string[];
  playing: boolean;
  speed?: number;
  loop?: boolean;
  onFinish?: () => void;
  /** El teléfono no pudo dibujar en 3D: quien lo muestra vuelve a la vista fija. */
  onError: () => void;
  className?: string;
  ref?: React.Ref<MotionStageHandle>;
}

const MotionStage: React.FC<MotionStageProps> = ({ motionKey, label, primarySlugs, secondarySlugs = [], playing, speed = 1, loop = true, onFinish, onError, className = '', ref }) => {
  const box = useRef<HTMLDivElement | null>(null), holder = useRef<HTMLDivElement | null>(null);
  const scene = useRef<MotionScene | null>(null), motion = useRef<Motion | null>(null);
  const state = useRef({ t: 0, yaw: 0, dirty: true });
  const live = useRef({ playing, speed, loop, onFinish, onError });
  live.current = { playing, speed, loop, onFinish, onError };
  const [ready, setReady] = useState(false);
  const [cue, setCue] = useState('');

  useImperativeHandle(ref, () => {
    const seek = (t: number) => { state.current.t = ((t % 1) + 1) % 1; state.current.dirty = true; };
    return { seek, step: (d) => seek(state.current.t + d), end: () => { const c = motion.current?.cues; seek(c && c.length > 1 ? c[1][0] - 0.001 : 0.5); } };
  }, []);

  useEffect(() => {
    let alive = true, raf = 0, last = 0, visible = true, shown = '';
    const wrap = box.current!, host = holder.current!;
    // Un lienzo nuevo por montaje: el contexto WebGL liberado al desmontar no se puede reutilizar
    const el = document.createElement('canvas'); el.className = 'absolute inset-0 h-full w-full'; host.append(el);
    const fail = (e?: unknown) => { if (!alive) return; console.warn('Animación 3D no disponible', e); live.current.onError(); };
    const size = () => { scene.current?.resize(wrap.clientWidth || 300, wrap.clientHeight || 220); state.current.dirty = true; };
    const ro = new ResizeObserver(size), io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    const lost = (e: Event) => { e.preventDefault(); fail('contexto perdido'); };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000), s = state.current, m = motion.current, p = live.current;
      // 30 imágenes por segundo bastan y cuidan la batería
      if (now - last < 30 || !m || !visible) return;
      last = now;
      if (p.playing) {
        s.t += (dt * p.speed) / m.dur;
        if (s.t >= 1) { if (p.loop) s.t %= 1; else { s.t = 0; p.onFinish?.(); } }
        s.dirty = true;
      }
      if (!s.dirty) return;
      s.dirty = false;
      scene.current?.render(s.t, s.yaw);
      const text = [...m.cues].reverse().find(([from]) => s.t >= from)?.[1] ?? m.cues[0]?.[1] ?? '';
      if (text !== shown) { shown = text; setCue(text); }
    };
    void import('./scene').then(({ createScene }) => createScene(el)).then((sc) => {
      if (!alive) { sc.dispose(); return; }
      scene.current = sc; ro.observe(wrap); io.observe(wrap); size();
      el.addEventListener('webglcontextlost', lost);
      setReady(true); raf = requestAnimationFrame(frame);
    }).catch(fail);
    return () => {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); el.removeEventListener('webglcontextlost', lost);
      scene.current?.dispose(); scene.current = null; el.remove(); setReady(false);
    };
  }, []);

  const muscles = `${primarySlugs.join()}|${secondarySlugs.join()}`;
  useEffect(() => {
    if (!ready) return;
    const m = getMotion(motionKey);
    if (!m) { live.current.onError(); return; }
    motion.current = m; state.current = { t: 0, yaw: 0, dirty: true };
    scene.current?.setMotion(m, primarySlugs, secondarySlugs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, motionKey, muscles]);

  const drag = useRef<number | null>(null);
  const stop = (e: React.TouchEvent) => e.stopPropagation(); // girar no debe cambiar de ejercicio
  return (
    <div
      ref={box}
      data-motion={motionKey}
      className={`relative h-full w-full overflow-hidden ${className}`}
      style={{ touchAction: 'pan-y', background: 'radial-gradient(ellipse 70% 62% at 50% 45%, #1b2128 0%, #0d1014 78%)' }}
      onTouchStart={stop} onTouchMove={stop} onTouchEnd={stop}
      onPointerDown={(e) => { drag.current = e.clientX; e.currentTarget.setPointerCapture?.(e.pointerId); }}
      onPointerMove={(e) => { if (drag.current === null) return; state.current.yaw -= (e.clientX - drag.current) * 0.6; state.current.dirty = true; drag.current = e.clientX; }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
    >
      <div ref={holder} role="img" aria-label={`Animación 3D: ${label}`} className="absolute inset-0" />
      {!ready && <span className="absolute inset-0 flex items-center justify-center text-[12px] text-[var(--tg-text-secondary)]">Cargando animación…</span>}
      {cue && (
        <span className="pointer-events-none absolute bottom-2 left-2 right-2 text-center text-[12px] font-bold leading-snug text-[var(--tg-text)]" style={{ textShadow: '0 1px 4px #000, 0 0 10px #000' }}>
          {cue}
        </span>
      )}
    </div>
  );
};
export default MotionStage;
