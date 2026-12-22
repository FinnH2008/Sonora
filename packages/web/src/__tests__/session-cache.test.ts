import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicUserDto } from '../client.js';
import {
  applySessionChange,
  loadRememberedSession,
  rememberSession,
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

describe('Gemerkte Sitzung', () => {
  function stubStorage(): Map<string, string> {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
    return store;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('kennt nach dem Neustart das Konto und vergisst es beim Abmelden', () => {
    stubStorage();
    expect(loadRememberedSession()).toBeUndefined();
    rememberSession(admin);
    expect(loadRememberedSession()?.user?.username).toBe('admin');
    rememberSession(null);
    expect(loadRememberedSession()).toBeUndefined();
  });

  it('verwirft beschädigte Einträge und kommt ohne Speicher aus', () => {
    const store = stubStorage();
    for (const broken of ['{kaputt', '{"id":1}', 'null']) {
      store.set('sonora:last-session', broken);
      expect(loadRememberedSession()).toBeUndefined();
    }
    vi.stubGlobal('window', {});
    expect(loadRememberedSession()).toBeUndefined();
    expect(() => {
      rememberSession(admin);
    }).not.toThrow();
  });
});
