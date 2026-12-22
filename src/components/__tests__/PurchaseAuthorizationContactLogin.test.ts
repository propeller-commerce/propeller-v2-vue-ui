// @vitest-environment happy-dom
// PurchaseAuthorizationConfigurator: per-row "Create login" / "Remove login" (PWP-1106).
// Mounts in happy-dom: the actions are clicks and awaited app handlers, which a server render never runs.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { PurchaseRole } from '@propeller-commerce/propeller-sdk-v2';
import PurchaseAuthorizationConfigurator from '../PurchaseAuthorizationConfigurator.vue';

const { loads } = vi.hoisted(() => ({ loads: { count: 0 } }));

const MANAGER = 1;
const contacts = [
  { contactId: MANAGER, firstName: 'Manager', email: 'm@shop.test', login: 'm@shop.test' },
  { contactId: 2, firstName: 'NoLogin', email: 'two@shop.test', login: null },
  { contactId: 3, firstName: 'HasLogin', email: 'three@shop.test', login: 'three@shop.test' },
];

vi.mock('@propeller-commerce/propeller-v2-core-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@propeller-commerce/propeller-v2-core-ui')>();
  return {
    ...actual,
    createServices: () => ({
      company: {
        getCompany: async () => {
          loads.count++;
          return { companyId: 37, name: 'Shop', contacts: { items: contacts, pages: 1 } };
        },
      },
    }),
  };
});

const manager = {
  contactId: MANAGER,
  purchaseAuthorizationConfigs: {
    items: [{ purchaseRole: PurchaseRole.AUTHORIZATION_MANAGER, company: { companyId: 37 } }],
  },
};

let app: App | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  app?.unmount();
  host?.remove();
  app = undefined;
  loads.count = 0;
});

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    await nextTick();
  }
}

async function mount(props: Record<string, unknown>): Promise<HTMLElement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  app = createApp({
    render: () =>
      h(PurchaseAuthorizationConfigurator as never, { graphqlClient: {}, user: manager, companyId: 37, ...props }),
  });
  app.mount(host);
  await flush();
  return host;
}

const row = (el: HTMLElement, name: string): HTMLElement =>
  [...el.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(name)) as HTMLElement;
const button = (el: HTMLElement, text: string): HTMLButtonElement | undefined =>
  [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

describe('PurchaseAuthorizationConfigurator contact logins', () => {
  it('shows no login actions unless the app wires them', async () => {
    const el = await mount({});
    expect(row(el, 'NoLogin')).toBeDefined();
    expect(button(el, 'Create login')).toBeUndefined();
    expect(button(el, 'Remove login')).toBeUndefined();
  });

  it('offers Create login only to contacts without one, and Remove login never on the manager row', async () => {
    const el = await mount({ onContactLoginCreate: vi.fn(), onContactLoginDelete: vi.fn() });
    expect(button(row(el, 'NoLogin'), 'Create login')).toBeDefined();
    expect(button(row(el, 'NoLogin'), 'Remove login')).toBeUndefined();
    expect(button(row(el, 'HasLogin'), 'Remove login')).toBeDefined();
    expect(button(row(el, 'HasLogin'), 'Create login')).toBeUndefined();
    expect(button(row(el, 'Manager'), 'Remove login')).toBeUndefined();
    expect(button(row(el, 'Manager'), 'Create login')).toBeUndefined();
  });

  it('creates a login, reloads the contacts and says so', async () => {
    const create = vi.fn(async () => undefined);
    const el = await mount({ onContactLoginCreate: create });
    const before = loads.count;
    button(row(el, 'NoLogin'), 'Create login')!.click();
    await flush();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ contactId: 2 }));
    expect(loads.count).toBe(before + 1);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Login created');
  });

  it('removes a login only after confirmation', async () => {
    const remove = vi.fn(async () => undefined);
    const el = await mount({ onContactLoginDelete: remove });
    button(row(el, 'HasLogin'), 'Remove login')!.click();
    await flush();
    expect(remove).not.toHaveBeenCalled();
    // Cancel goes back without removing.
    button(row(el, 'HasLogin'), 'Cancel')!.click();
    await flush();
    expect(button(row(el, 'HasLogin'), 'Remove login')).toBeDefined();
    button(row(el, 'HasLogin'), 'Remove login')!.click();
    await flush();
    button(row(el, 'HasLogin'), 'Remove')!.click();
    await flush();
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ contactId: 3 }));
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Login removed');
  });

  it('says so when the login was made but the set-password mail was not sent, and still reloads', async () => {
    const el = await mount({ onContactLoginCreate: async () => ({ mailSent: false }) });
    const before = loads.count;
    button(row(el, 'NoLogin'), 'Create login')!.click();
    await flush();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('could not be sent');
    expect(el.querySelector('[role="status"]')).toBeNull();
    expect(loads.count).toBe(before + 1);
  });

  it('shows an error when the app handler rejects, and does not reload', async () => {
    const el = await mount({
      onContactLoginCreate: async () => {
        throw new Error('403');
      },
      labels: { loginActionFailed: 'Mislukt' },
    });
    const before = loads.count;
    button(row(el, 'NoLogin'), 'Create login')!.click();
    await flush();
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Mislukt');
    expect(loads.count).toBe(before);
  });
});
