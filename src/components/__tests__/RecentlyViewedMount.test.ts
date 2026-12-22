// @vitest-environment happy-dom
// RecentlyViewed reads browser storage after mount, fetches the refs for the
// viewer and renders them newest first, never the current item.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createApp, h, nextTick, reactive, type App } from 'vue';
import { PropellerScopeKey } from '../../context/PropellerContext';
import { PropellerDepsKey } from '../../plugin';
import RecentlyViewed from '../RecentlyViewed.vue';
import { recordRecentlyViewed, RECENTLY_VIEWED_STORAGE_KEY } from '../../composables/shared/utils/recentlyViewed';

const { CATALOG, calls, scrolls } = vi.hoisted(() => ({
  CATALOG: [
    { productId: 1, names: [{ language: 'NL', value: 'Hamer' }], price: { gross: 10, net: 12.1 } },
    { productId: 2, names: [{ language: 'NL', value: 'Zaag' }], price: { gross: 20, net: 24.2 } },
    { clusterId: 9, names: [{ language: 'NL', value: 'Boorset' }] },
  ],
  calls: [] as Array<{ productIds: number[]; clusterIds: number[]; user: unknown; companyId: unknown; taxZone?: unknown }>,
  scrolls: [] as HTMLElement[],
}));

vi.mock('../../composables/vue/useProductSlider', async () => {
  const { ref } = await import('vue');
  return {
    useProductSlider: (opts: { user?: { value: unknown }; companyId?: { value: unknown }; taxZone?: { value: unknown } }) => {
      const products = ref<unknown[]>([]);
      return {
        products,
        loading: ref(false),
        error: ref(null),
        canScrollLeft: ref(false),
        canScrollRight: ref(false),
        fetchCrossupsells: async () => {},
        fetchProducts: async (productIds: number[], clusterIds: number[] = []) => {
          const taxZone = opts.taxZone?.value;
          calls.push({ productIds, clusterIds, user: opts.user?.value, companyId: opts.companyId?.value, ...(taxZone !== undefined && { taxZone }) });
          products.value = CATALOG.filter((i) =>
            'productId' in i ? productIds.includes(i.productId as number) : clusterIds.includes(i.clusterId as number),
          );
        },
        scrollLeft: () => {},
        scrollRight: () => {},
        onScroll: (el: HTMLElement) => {
          scrolls.push(el);
        },
      };
    },
  };
});

const CONFIG = { urls: { getProductUrl: () => '/p', getClusterUrl: () => '/c' } };

let app: App | undefined;
let host: HTMLElement | undefined;

beforeEach(() => {
  localStorage.clear();
  calls.length = 0;
  scrolls.length = 0;
});

afterEach(() => {
  app?.unmount();
  host?.remove();
  app = undefined;
  host = undefined;
});

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await nextTick();
}

async function mount(props: Record<string, unknown>): Promise<HTMLElement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  app = createApp({ render: () => h(RecentlyViewed, { language: 'NL', configuration: CONFIG, ...props }) });
  app.provide(PropellerDepsKey, {} as any);
  app.provide(PropellerScopeKey, { language: 'NL', includeTax: false, portalMode: 'open' } as any);
  app.mount(host);
  for (let i = 0; i < 4; i++) await nextTick();
  return host;
}

function names(el: HTMLElement): string {
  return el.querySelector('.propeller-recently-viewed')?.textContent ?? '';
}

describe('RecentlyViewed', () => {
  it('renders nothing and queries nothing for a new visitor', async () => {
    const el = await mount({ productId: 1 });
    expect(el.querySelector('.propeller-recently-viewed')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('shows the earlier item on the next product page, not the current one', async () => {
    recordRecentlyViewed('product', 1);
    recordRecentlyViewed('product', 2);
    const el = await mount({ productId: 2 });
    expect(calls).toEqual([{ productIds: [1], clusterIds: [], user: null, companyId: undefined }]);
    expect(names(el)).toContain('Hamer');
    expect(names(el)).not.toContain('Zaag');
  });

  it('orders newest first and includes clusters', async () => {
    recordRecentlyViewed('product', 1);
    recordRecentlyViewed('cluster', 9);
    recordRecentlyViewed('product', 2);
    const el = await mount({ productId: 5 });
    const text = names(el);
    expect(text.indexOf('Zaag')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Zaag')).toBeLessThan(text.indexOf('Boorset'));
    expect(text.indexOf('Boorset')).toBeLessThan(text.indexOf('Hamer'));
  });

  it('titles the strip through labels', async () => {
    recordRecentlyViewed('product', 1);
    const el = await mount({ productId: 2, labels: { title: 'Laatst bekeken' } });
    expect(el.querySelector('.propeller-product-slider__title')?.textContent?.trim()).toBe('Laatst bekeken');
  });

  it('defaults the title', async () => {
    recordRecentlyViewed('product', 1);
    const el = await mount({});
    expect(el.querySelector('.propeller-product-slider__title')?.textContent?.trim()).toBe('Recently viewed');
  });

  it('fetches with the viewer and company so prices are theirs', async () => {
    recordRecentlyViewed('product', 1);
    const user = { contactId: 77 };
    await mount({ productId: 2, user, companyId: 5 });
    expect(calls[0]).toMatchObject({ productIds: [1], user, companyId: 5 });
  });

  it('waits for a signed-in user before fetching', async () => {
    recordRecentlyViewed('product', 1);
    const state = reactive<Record<string, unknown>>({ productId: 2, isAuthenticated: true, user: null });
    await mount(state);
    expect(calls).toHaveLength(0);
    const user = { contactId: 77 };
    state.user = user;
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ productIds: [1], user });
  });

  it('fetches as a guest once the user wait times out', async () => {
    vi.useFakeTimers();
    try {
      recordRecentlyViewed('product', 1);
      await mount({ productId: 2, isAuthenticated: true });
      expect(calls).toHaveLength(0);
      vi.advanceTimersByTime(8000);
      await flush();
      expect(calls).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refetches when the tax zone changes', async () => {
    recordRecentlyViewed('product', 1);
    const state = reactive<Record<string, unknown>>({ productId: 2, taxZone: 'NL' });
    await mount(state);
    state.taxZone = 'BE';
    await flush();
    expect(calls.map((c) => c.taxZone)).toEqual(['NL', 'BE']);
  });

  it('measures the track for the scroll arrows once the pre-loaded items render', async () => {
    recordRecentlyViewed('product', 1);
    recordRecentlyViewed('product', 2);
    await mount({});
    expect(scrolls.some((el) => el.classList.contains('propeller-product-slider__track'))).toBe(true);
  });

  it('empties when logout clears the history under a mounted strip', async () => {
    recordRecentlyViewed('product', 1);
    const state = reactive<Record<string, unknown>>({ productId: 2, isAuthenticated: true, user: { contactId: 77 } });
    const el = await mount(state);
    expect(names(el)).toContain('Hamer');
    localStorage.removeItem(RECENTLY_VIEWED_STORAGE_KEY);
    state.user = null;
    state.isAuthenticated = false;
    await flush();
    expect(el.querySelector('.propeller-recently-viewed')).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('follows another tab clearing the history', async () => {
    recordRecentlyViewed('product', 1);
    const el = await mount({ productId: 2 });
    expect(names(el)).toContain('Hamer');
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    await flush();
    expect(el.querySelector('.propeller-recently-viewed')).toBeNull();
  });

  it('ignores corrupt storage', async () => {
    localStorage.setItem(RECENTLY_VIEWED_STORAGE_KEY, '{not json');
    const el = await mount({});
    expect(el.querySelector('.propeller-recently-viewed')).toBeNull();
  });
});
