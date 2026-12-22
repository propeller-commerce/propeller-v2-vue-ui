/**
 * Credential forms post, so a submit before hydration never puts the password or e-mail in the URL.
 */

import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import LoginForm from '../LoginForm.vue';
import RegisterForm from '../RegisterForm.vue';
import ForgotPassword from '../ForgotPassword.vue';

const client = { execute: async () => ({ data: {} }), setAccessToken: () => {}, getConfig: () => ({ headers: {} }), updateConfig: () => {} } as never;

async function formTags(component: unknown, props: Record<string, unknown>): Promise<string[]> {
  const html = await renderToString(createSSRApp({ render: () => h(component as never, props) }));
  return html.match(/<form[^>]*>/g) ?? [];
}

describe('password forms use method="post"', () => {
  it('LoginForm', async () => {
    const forms = await formTags(LoginForm, { graphqlClient: client });
    expect(forms.length).toBeGreaterThan(0);
    forms.forEach((f) => expect(f).toContain('method="post"'));
  });

  it('RegisterForm', async () => {
    const forms = await formTags(RegisterForm, { graphqlClient: client, showUserType: 'Customer' });
    expect(forms.length).toBeGreaterThan(0);
    forms.forEach((f) => expect(f).toContain('method="post"'));
  });
});

describe('ForgotPassword uses method="post"', () => {
  it('keeps the e-mail address out of the URL', async () => {
    const forms = await formTags(ForgotPassword, { graphqlClient: client });
    expect(forms.length).toBeGreaterThan(0);
    forms.forEach((f) => expect(f).toContain('method="post"'));
  });
});
