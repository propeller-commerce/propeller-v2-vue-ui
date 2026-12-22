// @vitest-environment happy-dom
// DeliveryDate preselects the cart's delivery date, unless that date has passed.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApp, h, type App } from 'vue';
import type { Cart } from '@propeller-commerce/propeller-sdk-v2';
import DeliveryDate from '../DeliveryDate.vue';

let app: App | undefined;

function preselected(initialDate: string): string[] {
  const picked: string[] = [];
  app = createApp({ render: () => h(DeliveryDate, { cart: {} as Cart, initialDate, onDateSelect: (d: string) => void picked.push(d) }) });
  app.mount(document.createElement('div'));
  return picked;
}

describe('DeliveryDate with the date saved on the cart', () => {
  afterEach(() => {
    app?.unmount();
    vi.useRealTimers();
  });

  it('offers the first available day when that date has passed', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 12), toFake: ['Date'] }); // a Tuesday
    expect(preselected('2026-12-10T11:02:29.413Z')).toEqual(['2026-12-23T00:00:00Z']);
  });

  it('keeps today and later days', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 12), toFake: ['Date'] });
    expect(preselected('2026-12-22T11:00:00.000Z')).toEqual(['2026-12-22T11:00:00Z']);
    expect(preselected('2026-12-29T11:00:00.000Z')).toEqual(['2026-12-29T11:00:00Z']);
  });
});
