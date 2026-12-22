// @vitest-environment happy-dom
// GridFilters' stock quantity stops at 99999 (the API's stock filter is a GraphQL Int),
// and a clearSignal pulse that keeps the parent's stock filter keeps it in the panel.

import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, reactive, type App } from 'vue';
import { PropellerScopeKey } from '../../context/PropellerContext';
import { PropellerDepsKey } from '../../plugin';
import GridFilters from '../GridFilters.vue';

let app: App | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  app?.unmount();
  host?.remove();
});

function mount(state: Record<string, unknown>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  app = createApp({
    render: () =>
      h(GridFilters as any, { filters: [], onFilterChange: () => {}, showAvailabilityFilter: true, ...state }),
  });
  app.provide(PropellerDepsKey, {} as any);
  app.provide(PropellerScopeKey, { language: 'NL', includeTax: false, portalMode: 'open', user: null } as any);
  app.mount(host);
  return host;
}

const pressed = (root: HTMLElement) =>
  [...root.querySelectorAll('.propeller-grid-filters__availability-option')]
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent?.trim());

describe('GridFilters stock quantity', () => {
  it('clamps a typed quantity to 99999 and disables + there', async () => {
    const changes: Array<[string, number]> = [];
    const root = mount({
      activeAvailability: 'in-stock',
      activeMinStock: 5,
      onAvailabilityChange: (sel: string, n: number) => changes.push([sel, n]),
    });
    const input = root.querySelector('.propeller-grid-filters__availability-quantity-input') as HTMLInputElement;
    expect(input.getAttribute('max')).toBe('99999');
    input.value = '9999999999';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await nextTick();
    expect(changes).toEqual([['in-stock', 99999]]);
    expect(input.value).toBe('99999');
    expect((root.querySelector('.propeller-grid-filters__quantity-increase') as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps an unchanged stock filter across a clearSignal pulse', async () => {
    const state = reactive({ clearSignal: 0, activeAvailability: 'in-stock', activeMinStock: 5 });
    const root = mount(state);

    state.clearSignal++;
    await nextTick();
    expect(pressed(root)).toEqual(['In stock']);
    const input = root.querySelector('.propeller-grid-filters__availability-quantity-input') as HTMLInputElement;
    expect(input.value).toBe('5');

    state.activeAvailability = 'all';
    state.clearSignal++;
    await nextTick();
    expect(pressed(root)).toEqual(['All products']);
  });
});
