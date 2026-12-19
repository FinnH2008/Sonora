import type { QueryClient } from '@tanstack/react-query';
import type { PublicUserDto } from './client.js';

export const SESSION_BOOTSTRAP_QUERY_KEY = ['auth', 'bootstrap'] as const;

export interface SessionBootstrap {
  authenticated: boolean;
  user: PublicUserDto | null;
  setupRequired: boolean;
  setupTokenRequired: boolean;
}

/**
 * Wechselt die Sitzung (Anmelden/Abmelden), ohne die Anmeldeabfrage selbst
 * zu verwerfen: Daten des alten Kontos werden entfernt, der Sitzungsstatus
 * wird sofort gesetzt (die Oberfläche schaltet ohne Neuladen um) und danach
 * beim Server bestätigt.
 */
export function applySessionChange(
  queryClient: QueryClient,
  user: PublicUserDto | null,
): void {
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== 'auth',
  });
  queryClient.setQueryData<SessionBootstrap>(
    SESSION_BOOTSTRAP_QUERY_KEY,
    (prev) => ({
      setupRequired: false,
      setupTokenRequired: false,
      ...prev,
      authenticated: user !== null,
      user,
    }),
  );
  void queryClient.invalidateQueries({ queryKey: ['auth'] });
}
