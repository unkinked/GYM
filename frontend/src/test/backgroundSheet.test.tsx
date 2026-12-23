import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const plugin = vi.hoisted(() => ({
  status: vi.fn(), requestUnrestrictedBattery: vi.fn(async () => {}), openAppSettings: vi.fn(async () => {}),
}));
vi.mock('@/services/background', () => ({ TrueGymBackground: plugin }));
vi.mock('@/services/nativeSecurity', async (original) => ({ ...(await original<object>()), isNativeAndroid: () => true }));

import { BackgroundSheet } from '@/components/BackgroundSheet';

const ready = { notifications: true, exactAlarms: true, restricted: false, unrestrictedBattery: true };
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Segundo plano y avisos', () => {
  it('con la batería optimizada pide quitar la restricción y vuelve a leer el estado', async () => {
    plugin.status.mockResolvedValueOnce({ ...ready, unrestrictedBattery: false }).mockResolvedValue(ready);
    render(<BackgroundSheet open onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar restricción' }));
    expect(plugin.requestUnrestrictedBattery).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByText('Sin restricciones.')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Quitar restricción' })).toBeNull();
  });

  it('si está restringida lleva a los ajustes de la app', async () => {
    plugin.status.mockResolvedValue({ ...ready, restricted: true, unrestrictedBattery: false });
    render(<BackgroundSheet open onClose={() => {}} />);
    expect(await screen.findByText(/^Restringida:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir ajustes' }));
    expect(plugin.openAppSettings).toHaveBeenCalledOnce();
  });
});
