// OrderAttachments lists an order's attachments with an app-provided download URL.
import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import OrderAttachments from '../OrderAttachments.vue';

const url = (orderId: number, attachmentId: string | number, language: string) =>
  `/api/orders/${orderId}/attachments/${attachmentId}?lang=${language}`;

const ORDER = {
  id: 7,
  media: {
    attachments: {
      items: [
        {
          id: 'a1',
          type: 'INVOICE',
          createdAt: '2026-03-04T10:00:00Z',
          alt: [
            { language: 'NL', value: 'Factuur 7' },
            { language: 'EN', value: 'Invoice 7' },
          ],
          description: [],
          tags: [],
          attachments: [{ language: 'nl', originalUrl: 'https://media.example.com/f/factuur.pdf', mimeType: 'application/pdf' }],
        },
        {
          id: 'a2',
          alt: [],
          description: [],
          tags: [],
          attachments: [{ language: 'nl', originalUrl: 'https://media.example.com/v0/b/bucket/o/orders%2F7%2Fpakbon%207.pdf?alt=media', mimeType: 'application/pdf' }],
        },
      ],
    },
  },
};

const render = (props: Record<string, unknown>) =>
  renderToString(createSSRApp({ render: () => h(OrderAttachments as any, { getDownloadUrl: url, ...props }) }));

describe('OrderAttachments', () => {
  it('lists each attachment with its name in the active language and a download link', async () => {
    const html = await render({ order: ORDER, language: 'EN' });
    expect(html).toContain('Invoice 7');
    expect(html).not.toContain('Factuur 7');
    expect(html).toContain('href="/api/orders/7/attachments/a1?lang=EN"');
    expect(html).toContain('href="/api/orders/7/attachments/a2?lang=EN"');
    expect(html).toContain('04-03-2026');
    expect(html).not.toContain('media.example.com');
  });

  it('leaves the link without a download attribute so a failed download shows the route error', async () => {
    const html = await render({ order: ORDER, language: 'EN' });
    expect(html).toContain('propeller-order-attachments__link');
    expect(html).not.toMatch(/<a[^>]*\sdownload[\s=>]/);
  });

  it('names the file in each download link for screen readers', async () => {
    const html = await render({ order: ORDER, language: 'EN', labels: { download: 'Downloaden' } });
    expect(html).toContain('aria-label="Downloaden Invoice 7"');
    expect(html).toContain('aria-label="Downloaden pakbon 7.pdf"');
  });

  it('falls back to the file name when there is no alt text', async () => {
    expect(await render({ order: ORDER, language: 'EN' })).toContain('pakbon 7.pdf');
  });

  it('routes every visible string and attachment type through labels', async () => {
    const html = await render({
      order: ORDER,
      language: 'NL',
      labels: { title: 'Bijlagen', download: 'Downloaden', colType: 'Soort', type_INVOICE: 'Factuur' },
    });
    expect(html).toContain('Bijlagen');
    expect(html).toContain('Downloaden');
    expect(html).toContain('Soort');
    expect(html).toMatch(/>\s*Factuur\s*</);
  });

  it('renders nothing without attachments', async () => {
    expect(await render({ order: { id: 7 } })).not.toContain('propeller-order-attachments');
    expect(await render({ order: { id: 7, media: { attachments: { items: [] } } } })).not.toContain('<table');
  });
});
