import { useCallback, useEffect, useRef, useState } from 'react';

const SAVE_DELAY_MS = 400;

/**
 * Campo de texto que se guarda en la base sin perder teclas: lo escrito vive en memoria y se confirma
 * tras una pausa, al salir del campo, al ocultar la app o al desmontar la pantalla.
 * `save` devuelve false si el texto no es válido; en ese caso, al salir vuelve el valor guardado.
 */
export function useDraft(saved: string, save: (text: string) => boolean) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focused = useRef(false);
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback((): boolean => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const text = pending.current;
    pending.current = null;
    return text === null ? true : saveRef.current(text);
  }, []);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, [flush]);

  // Llegó un valor nuevo desde fuera (deshacer, copiar anterior) o terminó de guardarse el propio
  useEffect(() => {
    if (!focused.current && pending.current === null) setDraft(null);
  }, [saved]);

  return {
    value: draft ?? saved,
    onFocus: () => {
      focused.current = true;
    },
    onChange: (e: { target: { value: string } }) => {
      pending.current = e.target.value;
      setDraft(e.target.value);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    onBlur: () => {
      focused.current = false;
      if (!flush() || draft === saved) setDraft(null);
    },
  };
}
