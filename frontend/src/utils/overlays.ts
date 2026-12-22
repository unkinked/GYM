/**
 * Cierra la capa superior abierta (hoja, visor o confirmación) y devuelve true si había alguna.
 * Pulsa el propio botón de cierre de la capa, así respeta su lógica y cubre todas las hojas
 * de la app sin registrar nada en cada pantalla:
 *  - role="alertdialog" (ConfirmDialog): su primer botón es siempre "Cancelar".
 *  - role="dialog" (BottomSheet, escáner, visor): botón con aria-label "Cerrar…"; si no tiene, Escape.
 */
export function closeTopOverlay(): boolean {
  const open = document.querySelectorAll<HTMLElement>('[role="dialog"],[role="alertdialog"]');
  const top = open[open.length - 1];
  if (!top) return false;
  const closer = top.querySelector<HTMLElement>(
    top.getAttribute('role') === 'alertdialog' ? 'button' : 'button[aria-label^="Cerrar"]',
  );
  if (closer) closer.click();
  else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  return true;
}
