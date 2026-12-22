// @vitest-environment happy-dom
// GridFilters: the search field of a filter group with many options (`optionSearchThreshold`).

import { describe, it, expect, afterEach } from 'vitest';
import { createApp, h, nextTick, reactive, type App } from 'vue';
import { PropellerScopeKey } from '../../context/PropellerContext';
import { PropellerDepsKey } from '../../plugin';
import GridFiltersPanel from '../GridFiltersPanel.vue';

const facet = (name: string, values: string[], count = 2) => ({
  id: name,
  attributeDescription: { id: name, name, descriptions: [{ language: 'EN', value: name }], type: 'TEXT' },
  type: 'TEXT',
  textFilters: values.map((value) => ({ value, count, countTotal: count, countActive: count, isSelected: false })),
});

const PLATFORMS = ['MiSeq System, MiniSeq System', 'NextSeq 2000 System, NextSeq 1000 System', 'NextSeq 550 System', 'Système Hélène'];

let app: App | undefined;
let host: HTMLElement;

afterEach(() => {
  app?.unmount();
  host?.remove();
});

// Through the panel, which hosts use: it has to pass the prop on.
async function mount(props: Record<string, unknown> = {}) {
  const state = reactive<Record<string, unknown>>({
    filters: [facet('PLATFORM', PLATFORMS)],
    collapsed: false,
    optionSearchThreshold: 3,
    ...props,
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  app = createApp({ render: () => h(GridFiltersPanel as any, { onFilterChange: () => {}, ...state }) });
  app.provide(PropellerDepsKey, {} as any);
  app.provide(PropellerScopeKey, { language: 'EN', includeTax: false, portalMode: 'open', user: null } as any);
  app.mount(host);
  await open();
  return state;
}

// New filters collapse a group without a ticked option, so open the groups again.
async function open() {
  for (const group of host.querySelectorAll('.propeller-grid-filters__group[data-expanded="false"]'))
    (group.querySelector('button') as HTMLButtonElement).click();
  await nextTick();
}

const field = () => host.querySelector('.propeller-grid-filters__search-input') as HTMLInputElement | null;
const options = () =>
  [...host.querySelectorAll('.propeller-grid-filters__option-label')].map((l) => l.firstChild!.textContent!.trim());
const empty = () => host.querySelector('.propeller-grid-filters__search-empty')?.textContent?.trim();

async function type(text: string) {
  field()!.value = text;
  field()!.dispatchEvent(new Event('input'));
  await nextTick();
}

describe('GridFilters option search', () => {
  it('shows the field only with the prop, and only above the threshold', async () => {
    const state = await mount({ optionSearchThreshold: undefined });
    expect(field()).toBeNull();
    state.optionSearchThreshold = 4;
    await nextTick();
    expect(field()).toBeNull();
    state.optionSearchThreshold = 3;
    await nextTick();
    expect(field()!.getAttribute('aria-label')).toBe('Search options');
    expect(options()).toEqual(PLATFORMS);
  });

  it('matches every word in any order, ignoring case and accents', async () => {
    await mount();
    await type('2000 nextseq');
    expect(options()).toEqual(['NextSeq 2000 System, NextSeq 1000 System']);
    await type(' systeme helene ');
    expect(options()).toEqual(['Système Hélène']);
    expect(empty()).toBeUndefined();
  });

  it('says when nothing matches, and keeps a ticked option visible', async () => {
    await mount({ activeTextFilters: { PLATFORM: ['NextSeq 550 System'] }, labels: { noOptionsMatch: 'Geen resultaten' } });
    await type('novaseq');
    expect(options()).toEqual(['NextSeq 550 System']);
    expect(empty()).toBe('Geen resultaten');
  });

  it('keeps the text per group when new counts arrive', async () => {
    const state = await mount({ filters: [facet('PLATFORM', PLATFORMS), facet('KIT', ['a', 'b', 'c', 'd'])] });
    await type('miniseq');
    state.filters = [facet('PLATFORM', PLATFORMS, 1), facet('KIT', ['a', 'b', 'c', 'd'], 1)];
    await nextTick();
    await open();
    expect(field()!.value).toBe('miniseq');
    expect(options()).toEqual([PLATFORMS[0], 'a', 'b', 'c', 'd']);
  });

  it('shows every option once the group is too small for the field', async () => {
    const state = await mount();
    await type('miniseq');
    state.filters = [facet('PLATFORM', PLATFORMS.slice(0, 3))];
    await nextTick();
    await open();
    expect(field()).toBeNull();
    expect(options()).toEqual(PLATFORMS.slice(0, 3));
  });

  it('empties the field on clearSignal', async () => {
    const state = await mount({ clearSignal: 0 });
    await type('miniseq');
    state.clearSignal = 1;
    await nextTick();
    await open();
    expect(field()!.value).toBe('');
    expect(options()).toEqual(PLATFORMS);
  });
});
