import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  connectionKind,
  currentConnection,
  secureOrigin,
  serverAddress,
} from '../features/connection/connection-model.js';
import { musicPathLine } from '../features/setup/folder-guide.js';

const page = (url: string) => new URL(url);

describe('Verbindung', () => {
  it('unterscheidet offen, verschlüsselt und nur auf diesem Gerät', () => {
    expect(connectionKind(page('http://192.168.178.20:3000'))).toBe('open');
    expect(connectionKind(page('http://nas.local:3000'))).toBe('open');
    expect(connectionKind(page('https://192.168.178.20:3443'))).toBe('secure');
    expect(connectionKind(page('http://localhost:3000'))).toBe('local');
    expect(connectionKind(page('http://[::1]:3000'))).toBe('local');
  });

  it('behält den Rechner und tauscht nur Schutz und Port', () => {
    expect(secureOrigin(page('http://nas.local:3000/#x'), 3443)).toBe(
      'https://nas.local:3443',
    );
    expect(secureOrigin(page('http://10.0.0.2:3000'), 443)).toBe(
      'https://10.0.0.2',
    );
  });
});

describe('Zeile für den Musikordner', () => {
  it('nimmt Pfade wörtlich, auch mit Leerzeichen und Dollarzeichen', () => {
    expect(musicPathLine(' /srv/Meine Musik $1 ')).toBe(
      "MUSIC_HOST_PATH='/srv/Meine Musik $1'",
    );
    expect(musicPathLine('"D:\\Musik"')).toBe("MUSIC_HOST_PATH='D:\\Musik'");
  });

  it('maskiert Anführungszeichen und verhindert weitere Zeilen', () => {
    expect(musicPathLine("/srv/Rock 'n' Roll\nPORT=1")).toBe(
      "MUSIC_HOST_PATH='/srv/Rock \\'n\\' RollPORT=1'",
    );
  });

  it('zeigt ohne Eingabe ein Beispiel', () => {
    expect(musicPathLine('  ')).toBe("MUSIC_HOST_PATH='/pfad/zu/deiner/musik'");
  });
});

describe('serverAddress', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('nimmt die Adresse des Servers', () => {
    vi.stubGlobal('window', {
      location: { origin: 'http://nas.local:3000' },
    });
    const address = serverAddress();
    expect(address && secureOrigin(address, 3443)).toBe(
      'https://nas.local:3443',
    );
    expect(currentConnection()).toBe('open');
  });

  it('kommt ohne Server aus', () => {
    vi.stubGlobal('window', { location: { origin: '' } });
    expect(serverAddress()).toBeNull();
    expect(currentConnection()).toBe('local');
  });
});
