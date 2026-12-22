/**
 * useCheckout sends its cart writes one after the other: the API refuses a write
 * while another one on the same cart is running (CART_CONCURRENT_WRITE_ERROR).
 */

import { describe, it, expect, vi } from 'vitest';
import { ref } from 'vue';
import { useCheckout } from '../useCheckout';

const { log } = vi.hoisted(() => ({ log: [] as string[] }));

vi.mock('@propeller-commerce/propeller-v2-core-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propeller-commerce/propeller-v2-core-ui')>();
  let running = false;
  const write = async (name: string) => {
    if (running) throw new Error('Another write to this cart is already in progress.');
    running = true;
    log.push(name);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running = false;
    if (name === 'BROKEN') throw new Error('refused');
    return { cartId: 'c1' };
  };
  return {
    ...actual,
    createServices: () => ({
      cart: {
        updateCart: ({ input }: { input: { paymentData: { method: string } } }) => write(input.paymentData.method),
        updateCartAddress: () => write('address'),
      },
    }),
  };
});

describe('cart writes in the checkout', () => {
  it('wait for each other, also after a refused one', async () => {
    const { updateCartSettings, updateCartAddress } = useCheckout({
      graphqlClient: {} as never,
      user: ref(null as never),
      configuration: { imageSearchFiltersGrid: {}, imageVariantFiltersSmall: {} } as never,
    });
    const results = await Promise.all([
      updateCartAddress('c1', 'INVOICE', {}),
      updateCartSettings('c1', { paymentMethod: 'BROKEN' }),
      updateCartSettings('c1', { paymentMethod: 'REKENING' }),
    ]);
    expect(log).toEqual(['address', 'BROKEN', 'REKENING']);
    expect(results).toEqual([{ cartId: 'c1' }, null, { cartId: 'c1' }]);
  });
});
