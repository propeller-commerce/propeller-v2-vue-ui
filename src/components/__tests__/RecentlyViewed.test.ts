/**
 * RecentlyViewed — server render is empty; the strip only exists after mount.
 */

import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import RecentlyViewed from '../RecentlyViewed.vue';

describe('RecentlyViewed — SSR', () => {
  it('renders nothing on the server', async () => {
    const html = await renderToString(
      createSSRApp({ render: () => h(RecentlyViewed, { productId: 1, labels: { title: 'Laatst bekeken' } } as never) }),
    );
    expect(html).not.toContain('propeller-recently-viewed');
    expect(html).not.toContain('Laatst bekeken');
  });
});
