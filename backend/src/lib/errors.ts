import type { ErrorCode } from '../../../shared/types.js';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details: unknown[] = [],
  ) {
    super(message);
  }
}
export const notFound = (what = 'Recurso') => new AppError(404, 'NOT_FOUND', `${what} no encontrado`);
export const badRequest = (message: string, details: unknown[] = []) => new AppError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = (message = 'No autenticado') => new AppError(401, 'UNAUTHORIZED', message);
export const invalidState = (message: string) => new AppError(409, 'INVALID_STATE', message);
