/**
 * useQuickOrder reads the user when it acts, not once at setup: a quick order mounted while the
 * signed-in user was still loading must add to that user's cart once the user has arrived.
 */

import { describe, it, expect, vi } from 'vitest';
import { ref } from 'vue';
import { useQuickOrder } from '../useQuickOrder';

const { initCalls } = vi.hoisted(() => ({ initCalls: [] as Array<Record<string, unknown>> }));

vi.mock('../../shared/utils/cartInit', () => ({
  initCart: async (config: Record<string, unknown>) => {
    initCalls.push(config);
    return { cartId: 'c1', items: [] };
  },
}));

vi.mock('@propeller-commerce/propeller-v2-core-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propeller-commerce/propeller-v2-core-ui')>();
  return {
    ...actual,
    createServices: () => ({
      cart: {
        bulkUpdateCartItems: async () => ({ created: 1, updated: 0 }),
        getCart: async () => ({ cartId: 'c1', items: [] }),
      },
    }),
  };
});

describe('useQuickOrder scope', () => {
  it('starts the cart for the user that has loaded since setup', async () => {
    const user = ref<{ contactId: number } | null>(null);
    const companyId = ref<number | undefined>(undefined);
    const { submit } = useQuickOrder({
      graphqlClient: {} as never,
      user: () => user.value as never,
      companyId,
      language: () => 'EN',
    });

    user.value = { contactId: 7 };
    companyId.value = 42;
    const res = await submit([{ productId: 1, quantity: 1 }]);

    expect(res.success).toBe(true);
    expect(initCalls.at(-1)).toMatchObject({ user: { contactId: 7 }, companyId: 42, language: 'EN' });
  });

  it('still takes plain values', async () => {
    const { submit } = useQuickOrder({ graphqlClient: {} as never, user: { contactId: 3 } as never, companyId: 5 });
    await submit([{ productId: 1, quantity: 1 }]);
    expect(initCalls.at(-1)).toMatchObject({ user: { contactId: 3 }, companyId: 5, language: 'NL' });
  });
});
