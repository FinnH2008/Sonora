import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  DatabaseError,
  DEFAULT_APP_NAME,
  HealthResponseSchema,
  NotFoundError,
  parseEnvConfig,
  ValidationError,
} from '../index.js';

describe('@sonora/core', () => {
  it('provides single-source default application name', () => {
    const config = parseEnvConfig({});
    expect(config.APP_NAME).toBe(DEFAULT_APP_NAME);
    expect(config.PORT).toBe(3000);
  });

  it('allows overriding APP_NAME and PORT via environment variables', () => {
    const config = parseEnvConfig({
      APP_NAME: 'CustomSonora',
      PORT: '4000',
      NODE_ENV: 'production',
    });
    expect(config.APP_NAME).toBe('CustomSonora');
    expect(config.PORT).toBe(4000);
    expect(config.NODE_ENV).toBe('production');
  });

  it('throws ConfigError when environment variables are invalid', () => {
    expect(() =>
      parseEnvConfig({
        PORT: '99999',
      }),
    ).toThrow(ConfigError);
  });

  it('validates minimal public health payload', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      appName: DEFAULT_APP_NAME,
    });
    expect(parsed.status).toBe('ok');
    expect(parsed.appName).toBe(DEFAULT_APP_NAME);
  });

  it('sets HTTP status codes and error codes on typed error classes', () => {
    const validationErr = new ValidationError('Invalid input');
    const notFoundErr = new NotFoundError('Resource missing');
    const dbErr = new DatabaseError('Query failed');

    expect(validationErr.statusCode).toBe(400);
    expect(validationErr.code).toBe('VALIDATION_ERROR');
    expect(notFoundErr.statusCode).toBe(404);
    expect(notFoundErr.code).toBe('NOT_FOUND');
    expect(dbErr.statusCode).toBe(500);
    expect(dbErr.code).toBe('DATABASE_ERROR');
  });
});
