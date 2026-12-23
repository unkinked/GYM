let ok: boolean | null = null;
/** ¿Puede este dispositivo dibujar en 3D? Se comprueba una sola vez. */
export function supports3d(): boolean {
  if (ok !== null) return ok;
  try {
    const gl = typeof WebGL2RenderingContext === 'undefined' ? null : document.createElement('canvas').getContext('webgl2');
    ok = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { ok = false; }
  return ok;
}
