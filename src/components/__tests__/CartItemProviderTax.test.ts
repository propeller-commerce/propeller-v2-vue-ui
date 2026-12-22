// CartItem follows the provider's VAT mode when the host passes no includeTax,
// as the cart pages do: the line price and its promotion, like the mini-cart.

import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { PropellerScopeKey } from '../../context/PropellerContext';
import { PropellerDepsKey } from '../../plugin';
import CartItem from '../CartItem.vue';

// 4 pieces at 10.00 excl. VAT (12.10 incl.); a promotion takes 2.50 off 2 of them.
const LINE = {
  itemId: 1,
  quantity: 4,
  price: 10,
  priceNet: 12.1,
  totalSum: 35,
  totalSumNet: 42.35,
  product: { productId: 7, sku: 'SKU-7', names: [{ language: 'NL', value: 'Pen' }] },
  incentive: { name: 'Two for less', quantity: 2, price: -2.5, code: 'D' },
};

async function renderInShop(includeTax: boolean, props: Record<string, unknown> = {}) {
  const app = createSSRApp({ render: () => h(CartItem as any, { cartId: 'c1', cartItem: LINE, ...props }) });
  app.provide(PropellerDepsKey, { currency: '€' } as any);
  app.provide(PropellerScopeKey, { language: 'NL', includeTax, portalMode: 'open', user: null } as any);
  return (await renderToString(app)).replace(/<!--[^>]*-->/g, '');
}

describe('CartItem VAT mode from the provider', () => {
  it('shows the line price and its promotion incl. VAT in an incl. VAT shop', async () => {
    const html = await renderInShop(true);
    expect(html).toMatch(/__price [^>]*>\s*€ 42,35\s*</);
    expect(html).toContain('€ 3,03 discount per piece on 2 pcs');
    expect(html).toMatch(/__price-before[^>]*>.*€ 48,40<\/s>/);
  });

  it('shows them excl. VAT in an excl. VAT shop', async () => {
    const html = await renderInShop(false);
    expect(html).toMatch(/__price [^>]*>\s*€ 35,00\s*</);
    expect(html).toContain('€ 2,50 discount per piece on 2 pcs');
  });

  it('lets an explicit includeTax prop win over the provider', async () => {
    const html = await renderInShop(true, { includeTax: false });
    expect(html).toMatch(/__price [^>]*>\s*€ 35,00\s*</);
  });
});

describe('CartItem VAT mode without a provider', () => {
  it('hands the price and surcharges slots false, not undefined', async () => {
    const tax = (name: string) => (slot: { includeTax?: unknown }) => h('i', { class: name }, String(slot.includeTax));
    const app = createSSRApp({
      render: () => h(CartItem as any, { cartId: 'c1', cartItem: LINE }, { price: tax('price-tax'), surcharges: tax('surcharges-tax') }),
    });
    const html = await renderToString(app);
    expect(html).toContain('<i class="price-tax">false</i>');
    expect(html).toContain('<i class="surcharges-tax">false</i>');
  });
});
