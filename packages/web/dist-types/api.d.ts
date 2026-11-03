import { type HealthResponse } from '@sonora/core';
export declare function parseHealthPayload(payload: unknown): HealthResponse;
export declare function fetchHealth(): Promise<HealthResponse>;
export { createSonoraApiClient, type SonoraApiClient, SonoraApiClientError, type SonoraClientOptions, } from './client.js';
//# sourceMappingURL=api.d.ts.map