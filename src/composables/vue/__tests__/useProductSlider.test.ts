/**
 * useProductSlider — fetchProducts prices for the current viewer, and only the latest fetch writes.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { ref } from 'vue';
import { useProductSlider } from '../useProductSlider';

const { pending, seen, crossupsells } = vi.hoisted(() => ({
  pending: [] as Array<(items: unknown[]) => void>,
  seen: [] as Array<Record<string, any>>,
  crossupsells: [] as unknown[],
}));

vi.mock('@propeller-commerce/propeller-v2-core-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propeller-commerce/propeller-v2-core-ui')>();
  return {
    ...actual,
    createServices: () => ({
      crossupsell: { getCrossupsells: async () => ({ items: crossupsells }) },
      category: {
        getCategory: (variables: Record<string, any>) =>
          new Promise((resolve) => {
            seen.push(variables);
            pending.push((items) => resolve({ products: { items } }));
          }),
      },
    }),
  };
});

const CONFIG = { baseCategoryId: 100, anonymousUserId: 3 };

afterEach(() => {
  pending.length = 0;
  seen.length = 0;
  crossupsells.length = 0;
});

describe('useProductSlider.fetchProducts', () => {
  it('uses the current user, company and tax zone', () => {
    const user = ref<any>({ contactId: 1 });
    const companyId = ref<number | undefined>(10);
    const taxZone = ref<string | undefined>('NL');
    const api = useProductSlider({ graphqlClient: {} as never, user, companyId, taxZone, configuration: CONFIG });
    user.value = { contactId: 2 };
    companyId.value = 20;
    taxZone.value = 'BE';
    void api.fetchProducts([5]);
    expect(seen[0].priceCalculateProductInput).toEqual({ taxZone: 'BE', companyId: 20, contactId: 2 });
    expect(seen[0].categoryProductSearchInput).toMatchObject({ productIds: [5], userId: 2, companyId: 20 });
  });

  it('keeps accepting a plain tax zone string', () => {
    const api = useProductSlider({ graphqlClient: {} as never, taxZone: 'DE', configuration: CONFIG });
    void api.fetchProducts([5]);
    expect(seen[0].priceCalculateProductInput).toEqual({ taxZone: 'DE' });
    expect(seen[0].categoryProductSearchInput.userId).toBe(3);
  });

  it('keeps the newest result when an older request answers last', async () => {
    const user = ref<any>(null);
    const api = useProductSlider({ graphqlClient: {} as never, user, configuration: CONFIG });
    const slow = api.fetchProducts([1]);
    user.value = { contactId: 2 };
    const fresh = api.fetchProducts([1]);
    pending[1]([{ productId: 1, price: { gross: 7 } }]);
    await fresh;
    pending[0]([{ productId: 1, price: { gross: 10 } }]);
    await slow;
    expect(api.products.value).toEqual([{ productId: 1, price: { gross: 7 } }]);
    expect(api.loading.value).toBe(false);
  });
});

describe('useProductSlider.fetchCrossupsells', () => {
  it('checks the assortment by ref: a listed member answered by its cluster row stays, product 7 is not cluster 7', async () => {
    crossupsells.push(
      { productTo: { productId: 14910 } },
      { productTo: { productId: 14911 } },
      { productTo: { productId: 14912 } },
      { productTo: { productId: 7 } },
      { clusterTo: { clusterId: 7 } },
      // Its member 14910 is allowed, but cluster 50 itself doesn't come back.
      { clusterTo: { clusterId: 50, products: [{ productId: 14910 }] } },
    );
    const api = useProductSlider({ graphqlClient: {} as never, configuration: CONFIG });
    const done = api.fetchCrossupsells({ productId: 1 });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(seen[0].categoryProductSearchInput).toMatchObject({ productIds: [14910, 14911, 14912, 7], clusterIds: [7, 50] });
    pending[0]([
      {
        clusterId: 48,
        // The row lists every member, hidden and unlisted ones too.
        products: [
          { productId: 14910, hidden: 'N', status: 'A' },
          { productId: 14911, hidden: 'Y', status: 'A' },
          { productId: 14912, hidden: 'N', status: 'N' },
        ],
      },
      { clusterId: 7 },
    ]);
    await done;
    expect(api.products.value).toEqual([{ productId: 14910 }, { clusterId: 7 }]);
  });
});
