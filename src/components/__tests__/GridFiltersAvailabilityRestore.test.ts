// A reloaded / shared ?availability=in-stock:5 URL shows "In stock" and 5 in the panel,
// even though the page passes clearSignal=0 (whose immediate watcher resets to 'all').

import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { PropellerScopeKey } from '../../context/PropellerContext';
import { PropellerDepsKey } from '../../plugin';
import GridFilters from '../GridFilters.vue';

function render(props: Record<string, unknown>) {
  const app = createSSRApp({
    render: () => h(GridFilters, { filters: [], showAvailabilityFilter: true, clearSignal: 0, ...props } as any),
  });
  app.provide(PropellerDepsKey, {} as any);
  app.provide(PropellerScopeKey, { language: 'NL', includeTax: false, portalMode: 'open', user: null } as any);
  return renderToString(app);
}

describe('GridFilters availability from the URL', () => {
  it('keeps the active in-stock selection and quantity on mount', async () => {
    const html = await render({ activeAvailability: 'in-stock', activeMinStock: 5 });
    expect(html).toMatch(/aria-pressed="true"[^>]*>\s*In stock/);
    expect(html).toContain('value="5"');
  });

  it('shows "All products" without an active selection', async () => {
    const html = await render({});
    expect(html).toMatch(/aria-pressed="true"[^>]*>\s*All products/);
    expect(html).not.toContain('propeller-grid-filters__availability-quantity-input');
  });
});
