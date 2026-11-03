export type SonoraErrorCode =
  | 'CONFIG_ERROR'
  | 'DATABASE_ERROR'
  | 'VALIDATION_ERROR'
  | 'AUTH_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'RANGE_NOT_SATISFIABLE'
  | 'INTERNAL_ERROR';

export class SonoraError extends Error {
  public readonly code: SonoraErrorCode;
  public readonly statusCode: number;

  constructor(
    message: string,
    code: SonoraErrorCode = 'INTERNAL_ERROR',
    statusCode = 500,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ConfigError extends SonoraError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'CONFIG_ERROR', 500, options);
  }
}

export class DatabaseError extends SonoraError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'DATABASE_ERROR', 500, options);
  }
}

export class ValidationError extends SonoraError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'VALIDATION_ERROR', 400, options);
  }
}

export class AuthError extends SonoraError {
  constructor(message = 'Authentication required', options?: ErrorOptions) {
    super(message, 'AUTH_ERROR', 401, options);
  }
}

export class ForbiddenError extends SonoraError {
  constructor(message = 'Insufficient permissions', options?: ErrorOptions) {
    super(message, 'FORBIDDEN', 403, options);
  }
}

export class NotFoundError extends SonoraError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'NOT_FOUND', 404, options);
  }
}

export class RateLimitError extends SonoraError {
  constructor(
    message = 'Too many requests; please try again later',
    options?: ErrorOptions,
  ) {
    super(message, 'RATE_LIMITED', 429, options);
  }
}

export class RangeNotSatisfiableError extends SonoraError {
  public readonly totalSizeBytes: number;

  constructor(
    totalSizeBytes: number,
    message = 'Requested byte range is not satisfiable',
    options?: ErrorOptions,
  ) {
    super(message, 'RANGE_NOT_SATISFIABLE', 416, options);
    this.totalSizeBytes = totalSizeBytes;
  }
}
