// @vitest-environment happy-dom
// OrderList reports an Enter search through onSearchApply, like the Search button.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { PropellerScopeKey } from '../../context/PropellerContext';
import { PropellerDepsKey } from '../../plugin';
import OrderList from '../OrderList.vue';

const { calls } = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>> }));

vi.mock('@propeller-commerce/propeller-v2-core-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propeller-commerce/propeller-v2-core-ui')>();
  return {
    ...actual,
    createServices: () => ({
      order: {
        getOrders: async (args: Record<string, unknown>) => {
          calls.push(args);
          return { items: [], itemsFound: 0, pages: 1, page: 1 };
        },
      },
    }),
  };
});

let app: App | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  app?.unmount();
  host?.remove();
  calls.length = 0;
});

describe('OrderList search on Enter', () => {
  it('searches with the typed term and reports it to onSearchApply', async () => {
    const applied: unknown[] = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    app = createApp({
      render: () =>
        h(OrderList as any, {
          graphqlClient: {},
          user: { contactId: 1 },
          enableSearch: true,
          onOrderClick: () => {},
          onSearchApply: (form: unknown) => applied.push(form),
        }),
    });
    app.provide(PropellerDepsKey, {} as any);
    app.provide(PropellerScopeKey, { language: 'NL', includeTax: false } as any);
    app.mount(host);
    await nextTick();

    const input = host.querySelector('.propeller-order-list__search-input') as HTMLInputElement;
    input.value = 'REF-9';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await nextTick();

    expect(calls.at(-1)?.term).toBe('REF-9');
    expect(applied).toEqual([{ term: 'REF-9' }]);
  });
});
