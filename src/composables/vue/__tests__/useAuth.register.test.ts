/**
 * useAuth (Vue) — registration without a password and without the welcome email.
 *
 * Drives the real SDK services through a fake GraphQLClient (same seam as
 * useAuth.magic.test.ts) and asserts on the operations sent.
 */

import { describe, it, expect, vi } from 'vitest';
import { ref } from 'vue';
import { useAuth, type RegisterSubmitHandler } from '../useAuth';

const SESSION = {
  accessToken: 'REG-AT',
  refreshToken: 'REG-RT',
  expirationTime: '2099-01-01T00:00:00.000Z',
};

type Call = { operationName: string; variables: any; token: string };

function makeFakeClient(overrides: Record<string, () => any> = {}) {
  let token = '';
  const calls: Call[] = [];
  const execute = vi.fn(async ({ operationName, variables }: { operationName: string; variables: any }): Promise<any> => {
    calls.push({ operationName, variables, token });
    if (overrides[operationName]) return overrides[operationName]();
    switch (operationName) {
      case 'companyCreate':
        return { data: { companyCreate: { companyId: 11 } } };
      case 'contactRegister':
        return { data: { contactRegister: { contact: { contactId: 21 }, session: SESSION } } };
      case 'customerRegister':
        return { data: { customerRegister: { customer: { customerId: 31 }, session: SESSION } } };
      case 'login':
        return { data: { login: { session: { accessToken: 'LOGIN-AT', refreshToken: 'LOGIN-RT', expirationTime: '2099-01-01T00:00:00.000Z' } } } };
      case 'viewer':
        return { data: { viewer: { __typename: 'Customer', customerId: 31 } } };
      case 'companyAddressCreate':
        return { data: { companyAddressCreate: { id: 1 } } };
      case 'customerAddressCreate':
        return { data: { customerAddressCreate: { id: 2 } } };
      default:
        return { data: { [operationName]: true } };
    }
  });
  const client = {
    execute,
    setAccessToken: vi.fn((t: string) => { token = t; }),
    getConfig: () => ({ headers: {} }),
    updateConfig: vi.fn(),
  };
  const ops = () => calls.map((c) => c.operationName);
  return { client, calls, ops, token: () => token };
}

const PERSON = { email: 'new@example.com', firstName: 'New', lastName: 'User' };
const ADDRESS = { street: 'Main', number: '1', postalCode: '1000AA', city: 'Amsterdam', country: 'NL' };
const WELCOME = /SendWelcomeEmailEvent$/;

describe('useAuth (vue) — registerContact without a password', () => {
  it('sends no password, never logs in and creates the addresses with the register session', async () => {
    const { client, calls, ops, token } = makeFakeClient();
    const auth = useAuth({ graphqlClient: client as never });

    const res = await auth.registerContact({ ...PERSON, companyName: 'Acme', ...ADDRESS, sameDeliveryAsBilling: true }, 'NL', true, false);

    expect(res).toEqual({ ok: true, data: {} });
    const register = calls.find((c) => c.operationName === 'contactRegister')!;
    expect('password' in register.variables.contactRegisterInput).toBe(false);
    expect(ops()).not.toContain('login');
    expect(ops().some((o) => WELCOME.test(o))).toBe(false);
    const addresses = calls.filter((c) => c.operationName === 'companyAddressCreate');
    expect(addresses).toHaveLength(2);
    expect(addresses.every((c) => c.token === 'REG-AT')).toBe(true);
    expect(token()).toBe('');
  });

  it('reports a failed registration instead of returning ok', async () => {
    const { client, ops } = makeFakeClient({
      contactRegister: () => ({ data: null, errors: [{ message: 'Failed to create authentication account for contact' }] }),
    });
    const auth = useAuth({ graphqlClient: client as never });

    const res = await auth.registerContact({ ...PERSON, companyName: 'Acme', ...ADDRESS }, 'NL', true, false);

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('Failed to create authentication account');
    expect(ops()).not.toContain('companyAddressCreate');
  });

  it('reports an error when the register response has no session for the addresses', async () => {
    const { client, ops } = makeFakeClient({
      contactRegister: () => ({ data: { contactRegister: { contact: { contactId: 21 }, session: null } } }),
    });
    const auth = useAuth({ graphqlClient: client as never });

    const res = await auth.registerContact({ ...PERSON, companyName: 'Acme', ...ADDRESS }, 'NL', true, false);

    expect(res.ok).toBe(false);
    expect(ops()).not.toContain('companyAddressCreate');
  });
});

describe('useAuth (vue) — registerCustomer without a password', () => {
  it('sends no password, never logs in and creates the addresses with the register session', async () => {
    const { client, calls, ops, token } = makeFakeClient();
    const auth = useAuth({ graphqlClient: client as never });

    const res = await auth.registerCustomer({ ...PERSON, ...ADDRESS, sameDeliveryAsBilling: true }, 'NL', true, false);

    expect(res).toEqual({ ok: true, data: {} });
    const register = calls.find((c) => c.operationName === 'customerRegister')!;
    expect('password' in register.variables.customerRegisterInput).toBe(false);
    expect(ops()).not.toContain('login');
    expect(ops().some((o) => WELCOME.test(o))).toBe(false);
    const addresses = calls.filter((c) => c.operationName === 'customerAddressCreate');
    expect(addresses).toHaveLength(2);
    expect(addresses.every((c) => c.token === 'REG-AT' && c.variables.input.customerId === 31)).toBe(true);
    expect(token()).toBe('');
  });

  it('reports an error when the register response has no session for the addresses', async () => {
    const { client, ops } = makeFakeClient({
      customerRegister: () => ({ data: { customerRegister: { customer: { customerId: 31 }, session: null } } }),
    });
    const auth = useAuth({ graphqlClient: client as never });

    const res = await auth.registerCustomer({ ...PERSON, ...ADDRESS }, 'NL', true, false);

    expect(res.ok).toBe(false);
    expect(ops()).not.toContain('customerAddressCreate');
  });
});

describe('useAuth (vue) — sendWelcomeEmail', () => {
  it('sends the welcome email by default', async () => {
    const { client, ops } = makeFakeClient();
    const auth = useAuth({ graphqlClient: client as never });

    await auth.registerContact({ ...PERSON, password: 'secret', companyName: 'Acme' }, 'NL', false);

    expect(ops()).toContain('triggerContactSendWelcomeEmailEvent');
  });

  it('skips the contact welcome email when sendWelcomeEmail is false', async () => {
    const { client, ops } = makeFakeClient();
    const auth = useAuth({ graphqlClient: client as never });

    await auth.registerContact({ ...PERSON, password: 'secret', companyName: 'Acme' }, 'NL', false, false);

    expect(ops().some((o) => WELCOME.test(o))).toBe(false);
  });

  it('skips the customer welcome email when sendWelcomeEmail is false, but still logs in', async () => {
    const { client, ops } = makeFakeClient();
    const auth = useAuth({ graphqlClient: client as never });

    await auth.registerCustomer({ ...PERSON, password: 'secret' }, 'NL', true, false);

    expect(ops()).toContain('login');
    expect(ops().some((o) => WELCOME.test(o))).toBe(false);
  });
});

describe('useAuth — onRegisterSubmit', () => {
  it('hands a contact registration to the app and sends no GraphQL', async () => {
    const { client, ops } = makeFakeClient();
    const user = { contactId: 21 };
    const onRegisterSubmit = vi.fn(async () => user as never);
    const auth = useAuth({ graphqlClient: client as never, onRegisterSubmit });

    const input = { ...PERSON, password: 'pw', companyName: 'Acme', ...ADDRESS };
    const res = await auth.registerContact(input, 'EN', true, false);

    expect(onRegisterSubmit).toHaveBeenCalledWith({
      userType: 'Contact', input, preferredLanguage: 'EN', autoLogin: true, sendWelcomeEmail: false,
    });
    expect(res).toEqual({ ok: true, data: { user } });
    expect(ops()).toEqual([]);
    expect(auth.loading.value).toBe(false);
  });

  it('returns no user when the app did not sign the customer in', async () => {
    const { client, ops } = makeFakeClient();
    const auth = useAuth({ graphqlClient: client as never, onRegisterSubmit: async () => null });

    const res = await auth.registerCustomer(PERSON, 'NL', false, true);

    expect(res).toEqual({ ok: true, data: {} });
    expect(ops()).toEqual([]);
  });

  it('reports the app error', async () => {
    const { client } = makeFakeClient();
    const auth = useAuth({
      graphqlClient: client as never,
      onRegisterSubmit: async () => { throw new Error('Email already in use'); },
    });

    expect(await auth.registerContact({ ...PERSON, companyName: 'Acme' })).toEqual({ ok: false, error: 'Email already in use' });
    expect(auth.error.value).toBe('Email already in use');
  });


  it('reads a ref handler at submit time (a prop bound after mount)', async () => {
    const { client, ops } = makeFakeClient();
    const handler = ref<RegisterSubmitHandler | undefined>(undefined);
    const auth = useAuth({ graphqlClient: client as never, onRegisterSubmit: handler });
    const onRegisterSubmit = vi.fn(async () => null);
    handler.value = onRegisterSubmit;

    await auth.registerCustomer(PERSON, 'NL', false, false);

    expect(onRegisterSubmit).toHaveBeenCalledOnce();
    expect(ops()).toEqual([]);
  });
});
