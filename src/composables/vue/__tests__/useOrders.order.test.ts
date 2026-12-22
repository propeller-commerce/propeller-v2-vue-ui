/**
 * useOrders — a slower, older order fetch never overwrites a newer one.
 */

import { describe, it, expect, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { useOrders } from '../useOrders';

const { pending, sent } = vi.hoisted(() => ({
  pending: new Map<string, (items: unknown[]) => void>(),
  sent: [] as Array<Record<string, unknown>>,
}));

vi.mock('@propeller-commerce/propeller-v2-core-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propeller-commerce/propeller-v2-core-ui')>();
  return {
    ...actual,
    createServices: () => ({
      order: {
        getOrders: (args: { term: string }) =>
          new Promise((resolve) => {
            sent.push(args);
            pending.set(args.term, (items) => resolve({ items, itemsFound: items.length, pages: 1, page: 1 }));
          }),
      },
    }),
  };
});

describe('useOrders out-of-order responses', () => {
  it('keeps the newest result when an older request answers last', async () => {
    const api = useOrders({ graphqlClient: {} as never, user: ref({ contactId: 1 } as never) });
    api.searchForm.value = { term: 'SLOW' };
    const slow = api.fetchOrders(1);
    api.searchForm.value = {};
    const fresh = api.fetchOrders(1);
    pending.get('')?.([{ id: 2 }, { id: 3 }]);
    await fresh;
    pending.get('SLOW')?.([{ id: 1 }]);
    await slow;

    expect(api.orders.value.map((o) => o.id)).toEqual([2, 3]);
    expect(api.loading.value).toBe(false);
  });
});

describe('useOrders sort input', () => {
  it('sends a sort only with a field, and defaults the direction to DESC', async () => {
    const api = useOrders({ graphqlClient: {} as never, user: ref({ contactId: 1 } as never) });
    api.searchForm.value = { term: 'A', sortInput: { order: 'ASC' } as never };
    void api.fetchOrders(1);
    api.searchForm.value = { term: 'B', sortInput: { field: 'TOTAL_GROSS' } as never };
    void api.fetchOrders(1);
    // The direction dropdown's placeholder writes ''.
    void api.fetchOrders(1, { term: 'C', sortInput: { field: 'TOTAL_GROSS', order: '' } as never });
    await Promise.resolve();
    expect(sent.find((a) => a.term === 'A')).not.toHaveProperty('sortInputs');
    expect(sent.find((a) => a.term === 'B')?.sortInputs).toEqual([{ field: 'TOTAL_GROSS', order: 'DESC' }]);
    expect(sent.find((a) => a.term === 'C')?.sortInputs).toEqual([{ field: 'TOTAL_GROSS', order: 'DESC' }]);
  });
});

describe('useOrders applied search form', () => {
  it('pages with the searched form, not unsearched edits', async () => {
    const api = useOrders({ graphqlClient: {} as never, user: ref({ contactId: 1 } as never) });
    api.applySearch({ term: 'APPLIED' });
    api.searchForm.value = { term: 'DRAFT', sortInput: { field: 'TOTAL_GROSS' } as never };
    api.goToPage(2);
    await nextTick();
    expect(sent.at(-1)).toEqual(expect.objectContaining({ page: 2, term: 'APPLIED' }));
    expect(sent.at(-1)).not.toHaveProperty('sortInputs');
  });

  it('keeps a search made before the user loads', async () => {
    const user = ref<unknown>(null);
    const api = useOrders({ graphqlClient: {} as never, user: user as never });
    api.applySearch({ term: 'EARLY' });
    user.value = { contactId: 1 };
    await nextTick();
    expect(sent.at(-1)).toEqual(expect.objectContaining({ page: 1, term: 'EARLY' }));
  });

  it('fetches page 1 once for a search made on page 2', async () => {
    const api = useOrders({ graphqlClient: {} as never, user: ref({ contactId: 1 } as never) });
    api.goToPage(2);
    await nextTick();
    const before = sent.length;
    api.applySearch({ term: 'ONCE' });
    await nextTick();
    pending.get('ONCE')?.([]);
    await new Promise((r) => setTimeout(r, 0));
    await nextTick();
    expect(sent.slice(before)).toEqual([expect.objectContaining({ page: 1, term: 'ONCE' })]);
  });
});
