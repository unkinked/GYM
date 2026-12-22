const queues = new Map<string, Promise<unknown>>();

/**
 * Ejecuta en orden las escrituras de un mismo registro. Leer, modificar y guardar en paralelo
 * (repeticiones y «completar» casi a la vez) perdía uno de los dos cambios.
 */
export function serial<T>(key: string, task: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(task);
  queues.set(key, next);
  const clean = () => {
    if (queues.get(key) === next) queues.delete(key);
  };
  next.then(clean, clean);
  return next;
}

/** Espera a que terminen las escrituras en curso (antes de finalizar un entrenamiento). */
export async function pendingWrites(): Promise<void> {
  await Promise.allSettled([...queues.values()]);
}
