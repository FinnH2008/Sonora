import { describe, expect, it } from 'vitest';
import {
  addToast,
  toastDuration,
  type ToastMessage,
} from '../design-system/toast.js';

const toast = (
  id: string,
  title: string,
  extra: Partial<ToastMessage> = {},
) => ({ id, title, tone: 'info' as const, ...extra });

describe('Meldungen', () => {
  it('tauscht „hinzugefügt“ gegen „entfernt“, statt beide zu stapeln', () => {
    const first = addToast([], toast('1', 'Hinzugefügt', { icon: 'heart' }));
    const second = addToast(
      first,
      toast('2', 'Entfernt', { icon: 'heart-off' }),
    );
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({
      id: '1',
      title: 'Entfernt',
      revision: 1,
    });
  });

  it('zeigt höchstens drei und behält Fehler einzeln', () => {
    let list: ToastMessage[] = [];
    for (const id of ['1', '2', '3', '4']) {
      list = addToast(list, toast(id, 'Fehler', { tone: 'danger' }));
    }
    expect(list.map((item) => item.id)).toEqual(['2', '3', '4']);
  });

  it('lässt lange Texte länger stehen', () => {
    expect(toastDuration({ title: 'Gespeichert' })).toBeLessThan(
      toastDuration({ title: 'Gespeichert', detail: 'x'.repeat(60) }),
    );
  });
});
