/**
 * useCheckout.placeOrder — an over-limit purchaser cannot place an order, by any caller.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { ref } from 'vue';
import { useCheckout } from '../useCheckout';

const { calls, cartTotal, legacy, unfinished } = vi.hoisted(() => ({
  calls: [] as string[],
  cartTotal: { value: 0, gross: undefined as number | undefined },
  legacy: { on: false },
  unfinished: { on: false },
}));

vi.mock('@propeller-commerce/propeller-v2-core-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propeller-commerce/propeller-v2-core-ui')>();
  return {
    ...actual,
    // core-ui 0.13.2 compared totalGross; `legacy.on` replays that.
    isCheckoutAllowed: (user: never, companyId: never, cart: { total?: { totalGross?: number } } | null) => {
      if (!legacy.on) return actual.isCheckoutAllowed(user, companyId, cart as never);
      const pac = actual.findPurchaserPac(user, companyId);
      return !pac || (cart?.total?.totalGross ?? 0) <= (pac.authorizationLimit ?? 0);
    },
    createServices: () => ({
      cart: {
        getCart: async () => {
          calls.push('getCart');
          return {
            cartId: 'c1',
            orderStatus: unfinished.on ? 'UNFINISHED' : 'NEW',
            items: [{ itemId: 'i1', quantity: 3 }],
            total: { totalNet: cartTotal.value, totalGross: cartTotal.gross ?? cartTotal.value },
          };
        },
        updateCart: async () => {
          calls.push('updateCart');
          return {};
        },
        updateCartItem: async ({ itemId, input }: { itemId: string; input: { quantity: number } }) => {
          calls.push(`updateCartItem ${itemId} x${input.quantity}`);
          return {};
        },
        processCart: async () => {
          calls.push('processCart');
          return { cartOrderId: 77 };
        },
      },
      order: { setOrderStatus: async () => ({}), triggerQuoteSendRequest: async () => ({}) },
    }),
  };
});

const purchaser = {
  contactId: 5,
  company: { companyId: 11 },
  purchaseAuthorizationConfigs: { items: [{ purchaseRole: 'PURCHASER', authorizationLimit: 500, company: { companyId: 11 } }] },
};
const configuration = { imageSearchFiltersGrid: {}, imageVariantFiltersSmall: {} } as never;
const checkout = (user: unknown) => useCheckout({ graphqlClient: {} as never, user: ref(user as never), configuration });

afterEach(() => {
  calls.length = 0;
  cartTotal.gross = undefined;
  legacy.on = false;
  unfinished.on = false;
});

describe('placeOrder and the purchase-authorization limit', () => {
  it('refuses an over-limit order for a purchaser, before processing the cart', async () => {
    cartTotal.value = 600;
    const result = await checkout(purchaser).placeOrder('c1', { orderStatus: 'NEW' });
    expect(result).toMatchObject({ ok: false });
    expect(calls).not.toContain('processCart');
  });

  it('leaves the reference and notes alone when it refuses', async () => {
    cartTotal.value = 600;
    const result = await checkout(purchaser).placeOrder('c1', { orderStatus: 'NEW', reference: 'PO-1', notes: 'n' });
    expect(result).toMatchObject({ ok: false });
    expect(calls).toEqual(['getCart']);
  });

  it('places an order within the limit', async () => {
    cartTotal.value = 400;
    expect(await checkout(purchaser).placeOrder('c1', { orderStatus: 'NEW' })).toMatchObject({ ok: true });
  });

  it('does not check for someone without a limit, or for a quote request', async () => {
    cartTotal.value = 9999;
    await checkout({ contactId: 6, company: { companyId: 11 } }).placeOrder('c1', { orderStatus: 'NEW' });
    await checkout(purchaser).placeOrder('c1', { isQuoteMode: true });
    expect(calls.filter((c) => c === 'processCart')).toHaveLength(2);
  });

  it('sees a user that loads after setup', async () => {
    cartTotal.value = 600;
    const user = ref<unknown>(null);
    const api = useCheckout({ graphqlClient: {} as never, user: user as never, configuration });
    user.value = purchaser;
    expect(await api.placeOrder('c1', { orderStatus: 'NEW' })).toMatchObject({ ok: false });
    expect(calls).not.toContain('processCart');
  });

  it('compares incl. VAT with a core-ui that reads totalGross', async () => {
    legacy.on = true;
    cartTotal.value = 545;
    cartTotal.gross = 450;
    expect(await checkout(purchaser).placeOrder('c1', { orderStatus: 'NEW' })).toMatchObject({ ok: false });
    expect(calls).not.toContain('processCart');
  });
});

describe('placeOrder with an order still waiting for its payment', () => {
  it('saves a line, quantity unchanged, first: the API then places a new order', async () => {
    unfinished.on = true;
    await checkout(null).placeOrder('c1', { orderStatus: 'UNFINISHED', finalizeOrder: false });
    expect(calls).toEqual(['getCart', 'updateCartItem i1 x3', 'processCart']);
  });

  it('leaves the lines of any other cart alone', async () => {
    await checkout(null).placeOrder('c1', { orderStatus: 'UNFINISHED', finalizeOrder: false });
    expect(calls).toEqual(['getCart', 'processCart']);
  });
});
