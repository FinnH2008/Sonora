import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { PublicUserDto } from '../client.js';
import {
  applySessionChange,
  SESSION_BOOTSTRAP_QUERY_KEY,
  type SessionBootstrap,
} from '../session-cache.js';

const admin = {
  id: 'u1',
  username: 'admin',
  roleName: 'admin',
} as unknown as PublicUserDto;

function setup(initial: SessionBootstrap, serverAnswer: SessionBootstrap) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(SESSION_BOOTSTRAP_QUERY_KEY, initial);
  queryClient.setQueryData(['catalog', 'albums'], ['altes Konto']);
  const observer = new QueryObserver<SessionBootstrap>(queryClient, {
    queryKey: SESSION_BOOTSTRAP_QUERY_KEY,
    queryFn: () => Promise.resolve(serverAnswer),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const seen: (string | null)[] = [];
  const unsubscribe = observer.subscribe((result) => {
    seen.push(result.data?.user?.username ?? null);
  });
  return { queryClient, observer, seen, unsubscribe };
}

describe('Sitzungswechsel (applySessionChange)', () => {
  it('switches the visible session right after login without a reload', async () => {
    const signedOut: SessionBootstrap = {
      authenticated: false,
      user: null,
      setupRequired: false,
      setupTokenRequired: false,
    };
    const { queryClient, observer, seen, unsubscribe } = setup(signedOut, {
      ...signedOut,
      authenticated: true,
      user: admin,
    });

    applySessionChange(queryClient, admin);

    // Sofort angemeldet — genau das blieb vorher aus.
    expect(observer.getCurrentResult().data?.user?.username).toBe('admin');
    expect(seen).toContain('admin');
    // Daten des vorherigen Kontos sind verworfen.
    expect(queryClient.getQueryData(['catalog', 'albums'])).toBeUndefined();
    // Und der Server bestätigt die Sitzung im Hintergrund.
    await queryClient.refetchQueries({ queryKey: ['auth'] });
    expect(observer.getCurrentResult().data?.authenticated).toBe(true);
    unsubscribe();
  });

  it('returns to the sign-in screen right after logout', () => {
    const signedIn: SessionBootstrap = {
      authenticated: true,
      user: admin,
      setupRequired: false,
      setupTokenRequired: false,
    };
    const { queryClient, observer, unsubscribe } = setup(signedIn, {
      ...signedIn,
      authenticated: false,
      user: null,
    });

    applySessionChange(queryClient, null);

    expect(observer.getCurrentResult().data?.user).toBeNull();
    expect(observer.getCurrentResult().data?.authenticated).toBe(false);
    unsubscribe();
  });
});
