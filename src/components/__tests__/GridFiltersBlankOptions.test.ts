// A product that stores '' for an attribute comes back as a blank facet option.
// It rendered as a lone "(12)" checkbox, and a group with only that option as an empty group.

import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { PropellerScopeKey } from '../../context/PropellerContext';
import { PropellerDepsKey } from '../../plugin';
import GridFilters from '../GridFilters.vue';

function render(props: Record<string, unknown>) {
  const app = createSSRApp({
    render: () => h(GridFilters, { filters: [], collapsed: false, clearSignal: 0, ...props } as any),
  });
  app.provide(PropellerDepsKey, {} as any);
  app.provide(PropellerScopeKey, { language: 'EN', includeTax: false, portalMode: 'open', user: null } as any);
  return renderToString(app);
}

const textFacet = (name: string, title: string, options: [string, number][]) => ({
  id: name,
  attributeDescription: { id: name, name, descriptions: [{ language: 'EN', value: title }], type: 'TEXT' },
  type: 'TEXT',
  textFilters: options.map(([value, n]) => ({ value, count: n, countTotal: n, countActive: n, isSelected: false })),
});

const optionLabels = (html: string) =>
  [...html.replace(/<!--[^>]*-->/g, '').matchAll(/__option-label[^>]*>([^<]*)<span/g)].map((m) => m[1].trim());
const counts = (html: string) => [...html.matchAll(/__option-count[^>]*>\s*\((\d+)\)/g)].map((m) => m[1]);

describe('GridFilters blank options', () => {
  it('hides a group whose only option is an empty value', async () => {
    const html = await render({
      filters: [textFacet('PRODUCT_COLOR', 'Color', [['', 12]]), textFacet('PRODUCT_MATERIAL', 'Material', [['  ', 12]])],
    });
    expect(html).not.toContain('propeller-grid-filters__group');
    expect(html).not.toContain('Color');
    expect(html).not.toContain('Material');
  });

  it('keeps the other options of a group that also has an empty one', async () => {
    const html = await render({
      filters: [textFacet('PRODUCT_STERILITY', 'Sterility', [['Non-sterile', 262], ['Sterile', 168], ['', 33]])],
    });
    expect(optionLabels(html)).toEqual(['Non-sterile', 'Sterile']);
    expect(counts(html)).toEqual(['262', '168']);
  });
});
