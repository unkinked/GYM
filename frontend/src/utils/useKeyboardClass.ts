import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';

const TYPING = 'input, textarea, select, [contenteditable="true"]';

/** Marca la página mientras el teclado está abierto, para que las barras fijas no suban con él (tokens.css). */
export function useKeyboardClass(): void {
  useEffect(() => {
    const root = document.documentElement;
    const show = (open: boolean) => root.toggleAttribute('data-keyboard', open);
    let tallest = window.innerHeight;
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        tallest = window.innerHeight;
      }
      tallest = Math.max(tallest, window.innerHeight);
      show(Boolean(document.activeElement?.matches(TYPING)) && tallest - window.innerHeight > 140);
    };
    window.addEventListener('resize', onResize);
    const native = Capacitor.isNativePlatform()
      ? [Keyboard.addListener('keyboardWillShow', () => show(true)), Keyboard.addListener('keyboardWillHide', () => show(false))]
      : [];
    return () => {
      window.removeEventListener('resize', onResize);
      native.forEach((l) => void l.then((h) => h.remove()).catch(() => {}));
      show(false);
    };
  }, []);
}
