/**
 * QuoteActions — an over-limit purchaser cannot accept a quote above their limit, and sees why.
 */

import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import QuoteActions from '../QuoteActions.vue';

const client = { execute: async () => ({ data: {} }), setAccessToken: () => {}, getConfig: () => ({ headers: {} }), updateConfig: () => {} } as never;
const purchaser = {
  contactId: 5,
  company: { companyId: 11 },
  purchaseAuthorizationConfigs: { items: [{ purchaseRole: 'PURCHASER', authorizationLimit: 500, company: { companyId: 11 } }] },
};
const quote = (net: number) => ({ id: 9, companyId: 11, status: 'QUOTATION', total: { net, gross: net } });

const render = (user: unknown, net: number) =>
  renderToString(createSSRApp({ render: () => h(QuoteActions as never, { graphqlClient: client, user, quote: quote(net) }) }));

describe('QuoteActions and the purchase-authorization limit', () => {
  it('replaces the accept action with a message above the limit', async () => {
    const html = await render(purchaser, 600);
    expect(html).toContain('propeller-quote-actions__over-limit');
    expect(html).not.toContain('propeller-quote-actions__submit');
  });

  it('offers the accept action within the limit and for unlimited contacts', async () => {
    expect(await render(purchaser, 400)).toContain('propeller-quote-actions__submit');
    expect(await render({ contactId: 6, company: { companyId: 11 } }, 9999)).toContain('propeller-quote-actions__submit');
  });

  it('accepts without the terms checkbox when it is turned off, and waits for it when shown', async () => {
    const submit = (html: string) => /<button[^>]*propeller-quote-actions__submit[^>]*>/.exec(html)?.[0] ?? '';
    const disabled = /\sdisabled(?=[\s>=])/;
    const off = await renderToString(
      createSSRApp({ render: () => h(QuoteActions as never, { graphqlClient: client, user: purchaser, quote: quote(400), showTermsAndConditions: false }) }),
    );
    expect(off).not.toContain('quote-actions-terms');
    expect(submit(off)).not.toMatch(disabled);
    expect(submit(await render(purchaser, 400))).toMatch(disabled);
  });

  it('measures as the server: no company means the default company, no total means over', async () => {
    const renderQuote = (user: unknown, q: object, companyId?: number) =>
      renderToString(
        createSSRApp({ render: () => h(QuoteActions as never, { graphqlClient: client, user, companyId, quote: { id: 9, status: 'QUOTATION', ...q } }) }),
      );
    expect(await renderQuote(purchaser, { total: { net: 600 } }, 12)).toContain('propeller-quote-actions__over-limit');
    expect(await renderQuote(purchaser, { total: { net: 400 } })).toContain('propeller-quote-actions__submit');
    expect(await renderQuote(purchaser, { companyId: 11 })).toContain('propeller-quote-actions__over-limit');
    expect(await renderQuote(purchaser, { companyId: 11, total: { net: null } })).toContain('propeller-quote-actions__over-limit');
    expect(await renderQuote({ contactId: 6, company: { companyId: 11 } }, { companyId: 11 })).toContain('propeller-quote-actions__submit');
  });
});
