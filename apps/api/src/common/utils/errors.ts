export class DomainError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const NotFound = (what: string) => new DomainError(`${what} not found`, 'NOT_FOUND', 404);
export const Conflict = (message: string, code = 'CONFLICT', details?: unknown) => new DomainError(message, code, 409, details);
export const BadRequest = (message: string, code = 'BAD_REQUEST', details?: unknown) => new DomainError(message, code, 400, details);
export const Forbidden = (message = 'You do not have permission to perform this action') => new DomainError(message, 'FORBIDDEN', 403);

export class InsufficientStockError extends DomainError {
  constructor(details: { sku?: string; variantId: string; requested: number; available?: number }) {
    super(
      details.sku ? `Insufficient stock for ${details.sku}` : 'Insufficient stock',
      'INSUFFICIENT_STOCK',
      409,
      details,
    );
  }
}
