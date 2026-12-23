import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  connectionKind,
  currentConnection,
  secureOrigin,
  serverAddress,
} from '../features/connection/connection-model.js';
import {
  examplePath,
  hostPathProblem,
  musicPathLine,
} from '../features/setup/folder-guide.js';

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
    expect(musicPathLine(' /srv/Meine Musik $1 ', '')).toBe(
      "MUSIC_HOST_PATH='/srv/Meine Musik $1'",
    );
    expect(musicPathLine('"D:\\Musik"', '')).toBe("MUSIC_HOST_PATH='D:/Musik'");
  });

  it('maskiert Anführungszeichen und verhindert weitere Zeilen', () => {
    expect(musicPathLine("/srv/Rock 'n' Roll\nPORT=1", '')).toBe(
      "MUSIC_HOST_PATH='/srv/Rock \\'n\\' RollPORT=1'",
    );
  });

  it('zeigt ohne Eingabe ein Beispiel', () => {
    expect(musicPathLine('  ', examplePath('synology'))).toBe(
      "MUSIC_HOST_PATH='/volume1/music'",
    );
  });

  it('erkennt Pfade, mit denen Docker nichts anfangen kann', () => {
    for (const fine of [
      '',
      '/mnt/media/Musik',
      'D:\\Musik',
      '"/volume1/music"',
    ]) {
      expect(hostPathProblem(fine), fine).toBeNull();
    }
    expect(hostPathProblem('\\\\nas\\musik')).toContain('Netzwerkfreigabe');
    expect(hostPathProblem('smb://nas/musik')).toContain('Netzwerkfreigabe');
    expect(hostPathProblem('~/Musik')).toContain('Schreib den Pfad aus');
    expect(hostPathProblem('./music')).toContain('mit / beginnen');
    expect(hostPathProblem('/')).toContain('der ganze Server');
    expect(hostPathProblem('/mnt/a:b')).toContain('Doppelpunkt');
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
