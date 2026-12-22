/**
 * AddToCart holds while a signed-in user is still loading, so an early add never starts an anonymous cart.
 */

import { describe, it, expect } from 'vitest';
import { createSSRApp, defineComponent, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { GraphQLClient } from '@propeller-commerce/propeller-sdk-v2';
import { propellerVue, PropellerProvider, createServices } from '../../index';
import AddToCart from '../AddToCart.vue';

const graphqlClient = new GraphQLClient({ endpoint: 'https://example.test/graphql' });
const services = createServices(graphqlClient);
const DISABLED = / disabled(=""|\s|>)/;
const product = { productId: 1, minimumQuantity: 1, unit: 1 } as never;

async function submitTag(scope: Record<string, unknown>, cartId?: string): Promise<string> {
  const Root = defineComponent({
    render: () =>
      h(PropellerProvider, { language: 'EN', ...scope }, { default: () => h(AddToCart as never, { product, createCart: true, cartId }) }),
  });
  const app = createSSRApp(Root);
  app.use(propellerVue, { graphqlClient, services, currency: '€', configuration: {} });
  const html = await renderToString(app);
  return html.match(/<button[^>]*propeller-add-to-cart__submit[^>]*>/)?.[0] ?? '';
}

describe('AddToCart while the user is loading', () => {
  it('is disabled when authenticated but the user has not loaded', async () => {
    const tag = await submitTag({ user: null, isAuthenticated: true });
    expect(tag).not.toBe('');
    expect(tag).toMatch(DISABLED);
    expect(tag).toContain('aria-busy="true"');
  });

  it('is enabled for a guest', async () => {
    expect(await submitTag({ user: null, isAuthenticated: false })).not.toMatch(DISABLED);
    expect(await submitTag({ user: null })).not.toMatch(DISABLED);
  });

  it('is enabled once the user has loaded', async () => {
    expect(await submitTag({ user: { contactId: 7 }, isAuthenticated: true })).not.toMatch(DISABLED);
  });
});

describe('AddToCart with a known cart', () => {
  it('does not hold when the cart already exists', async () => {
    expect(await submitTag({ user: null, isAuthenticated: true }, 'cart-1')).not.toMatch(DISABLED);
  });
});
