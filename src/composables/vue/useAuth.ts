/**
 * useAuth (Vue) — Login, registration, and forgot-password flows.
 *
 * Covers: LoginForm, RegisterForm, ForgotPassword components.
 *
 * Responsibilities:
 * - login: LoginService + getViewer for session token + user
 * - registerContact: createCompany → registerContact (ContactRegisterInput wrapper) → createCompanyAddress
 * - registerCustomer: registerCustomer (CustomerRegisterInput wrapper) → login → createCustomerAddress
 * - forgotPassword: UserService.sendPasswordResetEmail
 */

import { ref, unref, type MaybeRef, type Ref } from 'vue';
import { AddressType, Gender, LoginService, UserService, YesNo, MagicTokenService } from '@propeller-commerce/propeller-sdk-v2';
import type {
  GraphQLClient,
  Contact,
  Customer,
  CreateCompanyInput,
  CompanyAddressCreateInput,
  CustomerAddressCreateInput,
} from '@propeller-commerce/propeller-sdk-v2';
import type {
  ViewerInput,
  ContactRegisterInput,
  CustomerRegisterInput,
  PasswordResetInput,
  MagicToken,
  MagicTokenCreateInput,
} from '@propeller-commerce/propeller-sdk-v2';
import { isCustomer, ok, err, type Result } from '@propeller-commerce/propeller-v2-core-ui';
import { createServices } from '@propeller-commerce/propeller-v2-core-ui';

// ── Types ──────────────────────────────────────────────────────────────────

/**
 * Success payload for login / registerContact / registerCustomer.
 *
 * `user` + tokens are optional: the `autoLogin: false` branches of the
 * register flows complete server-side but deliberately drop the session,
 * yielding an `ok({})`.
 */
export interface AuthSuccess {
  user?: Contact | Customer;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
}

/** Backwards-friendly alias kept for the public `UseAuth*` type re-exports. */
export type LoginResult = Result<AuthSuccess, string>;

export interface RegisterContactInput {
  email: string;
  password?: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  phone?: string;
  gender?: Gender;
  companyName?: string;
  vatNumber?: string;
  cocNumber?: string;
  street?: string;
  number?: string;
  numberExtension?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  deliveryStreet?: string;
  deliveryNumber?: string;
  deliveryNumberExtension?: string;
  deliveryPostalCode?: string;
  deliveryCity?: string;
  deliveryCountry?: string;
  sameDeliveryAsBilling?: boolean;
}

export interface RegisterCustomerInput {
  email: string;
  password?: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  phone?: string;
  gender?: Gender;
  street?: string;
  number?: string;
  numberExtension?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  deliveryStreet?: string;
  deliveryNumber?: string;
  deliveryNumberExtension?: string;
  deliveryPostalCode?: string;
  deliveryCity?: string;
  deliveryCountry?: string;
  sameDeliveryAsBilling?: boolean;
}

/** What `onRegisterSubmit` receives: the form data and the registration options. */
export type RegisterSubmitRequest = {
  /** Language for the new account and its emails. */
  preferredLanguage: string;
  /** Sign the new account in after registering. */
  autoLogin: boolean;
  /** Send the welcome email. */
  sendWelcomeEmail: boolean;
} & (
  | { userType: 'Contact'; input: RegisterContactInput }
  | { userType: 'Customer'; input: RegisterCustomerInput }
);

/** Registers on the app's server; resolves to the signed-in user, or `null` when not signed in. Throws on failure. */
export type RegisterSubmitHandler = (request: RegisterSubmitRequest) => Promise<Contact | Customer | null>;

export interface UseAuthOptions {
  graphqlClient: GraphQLClient;
  /** Replaces the browser-side registration calls with the app's own (e.g. a server route). A ref is read at submit time. */
  onRegisterSubmit?: MaybeRef<RegisterSubmitHandler | undefined>;
  language?: string;
  onAuthHeaderUpdate?: (token: string) => void;
  configuration?: any;
}

export interface UseAuthReturn {
  loading: Ref<boolean>;
  error: Ref<string | null>;
  login: (
    email: string,
    password: string,
    onLoginSubmit?: (email: string, password: string) => Promise<Contact | Customer>,
  ) => Promise<Result<AuthSuccess, string>>;
  magicLogin: (token: string) => Promise<Result<AuthSuccess, string>>;
  createMagicToken: (input: MagicTokenCreateInput) => Promise<Result<MagicToken, string>>;
  registerContact: (
    input: RegisterContactInput,
    preferredLanguage?: string,
    autoLogin?: boolean,
    sendWelcomeEmail?: boolean,
  ) => Promise<Result<AuthSuccess, string>>;
  registerCustomer: (
    input: RegisterCustomerInput,
    preferredLanguage?: string,
    autoLogin?: boolean,
    sendWelcomeEmail?: boolean,
  ) => Promise<Result<AuthSuccess, string>>;
  forgotPassword: (email: string) => Promise<Result<void, string>>;
}

// ── Composable ────────────────────────────────────────────────────────────────

/**
 * A viewer search/pagination input (contactPAConfigInput /
 * contactCompaniesSearchInput) must be a GraphQL *input object*. A truthiness
 * guard is not enough: an empty array `[]` is truthy yet the backend rejects it
 * ("Expected type ContactPurchaseAuthorizationConfigSearchInput to be an
 * object"). Only spread values that are genuine non-array objects so a host that
 * configures `[]` (or anything non-object) is safely omitted instead of erroring
 * the whole viewer query.
 */
const isViewerSearchInput = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function useAuth(options: UseAuthOptions): UseAuthReturn {
  const { graphqlClient, language = 'NL', onAuthHeaderUpdate, configuration, onRegisterSubmit } = options;
  const loading = ref(false);
  const error = ref<string | null>(null);

  // The app registers (no tokens reach this composable); `user` is set only when signed in.
  async function submitRegistration(
    request: RegisterSubmitRequest,
    handler: RegisterSubmitHandler,
  ): Promise<Result<AuthSuccess, string>> {
    loading.value = true;
    error.value = null;
    try {
      const user = await handler(request);
      return ok(user ? { user } : {});
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Registration failed';
      error.value = msg;
      return err(msg);
    } finally {
      loading.value = false;
    }
  }

  // ── Login ─────────────────────────────────────────────────────────────────

  async function login(
    email: string,
    password: string,
    onLoginSubmit?: (email: string, password: string) => Promise<Contact | Customer>,
  ): Promise<Result<AuthSuccess, string>> {
    loading.value = true;
    error.value = null;
    try {
      if (onLoginSubmit) {
        const user = await onLoginSubmit(email, password);
        return ok({ user });
      }
      const loginService = createServices(graphqlClient).login;
      const loginResult = await loginService.login({ email, password });
      const session = loginResult?.session;
      const accessToken = session?.accessToken;
      const refreshToken = session?.refreshToken;
      const expiresAt = session?.expirationTime;
      if (accessToken) {
        graphqlClient.setAccessToken(accessToken);
        onAuthHeaderUpdate?.(accessToken);
      }
      const userService = createServices(graphqlClient).user;
      const viewerInput: ViewerInput = {
        ...(configuration?.contactTrackAttributes?.length && {
          contactAttributesInput: { attributeDescription: { names: configuration.contactTrackAttributes } },
        }),
        ...(configuration?.customerTrackAttributes?.length && {
          customerAttributesInput: { attributeDescription: { names: configuration.customerTrackAttributes } },
        }),
        ...(configuration?.companyTrackAttributes?.length && {
          companyAttributesInput: { attributeDescription: { names: configuration.companyTrackAttributes } },
        }),
        // Contact-scoped pagination inputs. Kept out unless the host supplies a
        // real input object — see isViewerSearchInput (an empty array `[]` is
        // truthy but invalid and 400s the whole viewer query).
        ...(isViewerSearchInput(configuration?.contactPAConfigInput) && {
          contactPAConfigInput: configuration.contactPAConfigInput,
        }),
        ...(isViewerSearchInput(configuration?.contactCompaniesSearchInput) && {
          contactCompaniesSearchInput: configuration.contactCompaniesSearchInput,
        }),
      };
      const viewer = await userService.getViewer(viewerInput);
      const user = viewer as Contact | Customer;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('userLoggedIn', { detail: { user } }));
      }
      return ok({ user, accessToken, refreshToken, expiresAt });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Login failed';
      error.value = msg;
      return err(msg);
    } finally {
      loading.value = false;
    }
  }

  // ── Magic-token login ───────────────────────────────────────────────────────
  // Passwordless: exchange a backend-issued magic token for a session, then run
  // the IDENTICAL tail as login() (Bearer + getViewer). The token is
  // single-use/expiring and typically arrives in a deep link (ERP / punchout
  // handoff). See MagicTokenService.magicTokenLogin.

  async function magicLogin(token: string): Promise<Result<AuthSuccess, string>> {
    loading.value = true;
    error.value = null;
    let tokenSet = false;
    try {
      const loginResult = await new MagicTokenService(graphqlClient).magicTokenLogin(token);
      const session = loginResult?.session;
      const accessToken = session?.accessToken;
      const refreshToken = session?.refreshToken;
      const expiresAt = session?.expirationTime;
      // A failed exchange can come back as `magicTokenLogin: null` with errors (the SDK
      // returns null on partial errors) instead of a throw. No session = failure, never an
      // anonymous "success" that sends the visitor on to the redirect.
      if (!accessToken) throw new Error('Magic-token login failed');
      if (accessToken) {
        // Mirrors login(): setAccessToken here (the host persists the token). NB
        // this is the un-hardened Vue path — the React package uses an in-memory
        // header only. Fold into the pending Vue localStorage-hardening pass.
        graphqlClient.setAccessToken(accessToken);
        tokenSet = true;
        onAuthHeaderUpdate?.(accessToken);
      }
      const userService = createServices(graphqlClient).user;
      const viewerInput: ViewerInput = {
        ...(configuration?.contactTrackAttributes?.length && {
          contactAttributesInput: { attributeDescription: { names: configuration.contactTrackAttributes } },
        }),
        ...(configuration?.customerTrackAttributes?.length && {
          customerAttributesInput: { attributeDescription: { names: configuration.customerTrackAttributes } },
        }),
        ...(configuration?.companyTrackAttributes?.length && {
          companyAttributesInput: { attributeDescription: { names: configuration.companyTrackAttributes } },
        }),
        // See isViewerSearchInput — an empty array `[]` is truthy but 400s the viewer.
        ...(isViewerSearchInput(configuration?.contactPAConfigInput) && {
          contactPAConfigInput: configuration.contactPAConfigInput,
        }),
        ...(isViewerSearchInput(configuration?.contactCompaniesSearchInput) && {
          contactCompaniesSearchInput: configuration.contactCompaniesSearchInput,
        }),
      };
      const viewer = await userService.getViewer(viewerInput);
      // A token with no viewer behind it is no login either: same failure as no session.
      if (!viewer) throw new Error('Magic-token login failed');
      const user = viewer as Contact | Customer;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('userLoggedIn', { detail: { user } }));
      }
      return ok({ user, accessToken, refreshToken, expiresAt });
    } catch (e: unknown) {
      if (tokenSet) {
        // Leave no half session: drop the token set above and tell the host.
        graphqlClient.setAccessToken('');
        onAuthHeaderUpdate?.('');
      }
      const msg = e instanceof Error ? e.message : 'Magic-token login failed';
      error.value = msg;
      return err(msg);
    } finally {
      loading.value = false;
    }
  }

  // ── Create magic token ──────────────────────────────────────────────────────
  // Issue a magic token for a contact/customer (authenticated call). Returns the
  // MagicToken whose `id` is embedded in a magic-login link. The real caller is
  // punchout link-generation; exposed here as the auth-adjacent capability.

  async function createMagicToken(input: MagicTokenCreateInput): Promise<Result<MagicToken, string>> {
    loading.value = true;
    error.value = null;
    try {
      const token = await new MagicTokenService(graphqlClient).createMagicToken(input);
      return ok(token);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to create magic token';
      error.value = msg;
      return err(msg);
    } finally {
      loading.value = false;
    }
  }

  // ── Register contact ──────────────────────────────────────────────────────
  // Contact registration path:
  // createCompany → registerContact (ContactRegisterInput) → createCompanyAddress(es)

  async function registerContact(
    input: RegisterContactInput,
    preferredLanguage = language,
    autoLogin = true,
    sendWelcomeEmail = true,
  ): Promise<Result<AuthSuccess, string>> {
    const submit = unref(onRegisterSubmit);
    if (submit) {
      return submitRegistration(
        { userType: 'Contact', input, preferredLanguage, autoLogin, sendWelcomeEmail },
        submit,
      );
    }
    loading.value = true;
    error.value = null;
    try {
      const userService = createServices(graphqlClient).user;
      const companyService = createServices(graphqlClient).company;
      const addressService = createServices(graphqlClient).address;

      let companyId: number | undefined;
      if (input.companyName) {
        const companyInput: CreateCompanyInput = {
          name: input.companyName,
          ...(input.vatNumber && { taxNumber: input.vatNumber }),
          ...(input.cocNumber && { cocNumber: input.cocNumber }),
          email: input.email,
          ...(input.phone && { phone: input.phone }),
        };
        const company = await companyService.createCompany({
          input: companyInput,
          contactPAConfigInput: { page: 1, offset: 10 },
          companyAttributesInput: {},
          contactSearchArguments: { page: 1, offset: 10 },
        });
        companyId = company.companyId;
      }

      const contactInput: ContactRegisterInput = {
        contactRegisterInput: {
          email: input.email,
          ...(input.password && { password: input.password }),
          firstName: input.firstName,
          ...(input.middleName && { middleName: input.middleName }),
          lastName: input.lastName,
          ...(input.phone && { phone: input.phone }),
          ...(input.gender && { gender: input.gender }),
          primaryLanguage: preferredLanguage,
          parentId: companyId as number,
        },
        companyAttributesInput: {},
        contactAttributesInput: {},
        contactPAConfigInput: { page: 1, offset: 10 },
      };
      // The contact-register response carries the new contact's id AND a freshly
      // issued `session` (accessToken/refreshToken/expirationTime) — the backend
      // logs the contact in as part of registration. We capture both here.
      //
      // The response also includes a `favoriteLists` sub-selection that the
      // FavoriteListsV2 service rejects with FORBIDDEN for newly-created contacts.
      // That's a *partial* error: the SDK's executeMutation returns `data`
      // alongside the error (it only throws when `data` is null), so
      // `registerResult` — including `session` — is still returned. The try/catch
      // is defensive in case a future SDK change starts throwing on partials.
      let registeredContactId: number | undefined;
      let registerAccessToken: string | undefined;
      let registerError: unknown;
      try {
        const registerResult = await userService.registerContact(contactInput);
        registeredContactId = (registerResult?.contact as unknown as Contact | undefined)?.contactId;
        registerAccessToken = registerResult?.session?.accessToken;
      } catch (e) {
        // Swallow: contact creation succeeded server-side; the only failing
        // sub-selection is the favoriteLists field, which is empty for new users.
        registerError = e;
      }

      // Without a password there is no login() to fall back on, so fail loudly.
      if (!input.password) {
        if (!registeredContactId) throw registerError ?? new Error('Registration failed');
        if (input.street && companyId && !registerAccessToken) {
          throw new Error('Registration returned no session to create the addresses');
        }
      }

      // Authenticate company-address creation with the token from the register
      // response — NOT with a separate login(). `companyAddressCreate` is a
      // company-scoped mutation the backend authorizes against the logged-in
      // contact; called anonymously (API key only) it returns FORBIDDEN. Set the
      // register-session token on graphqlClient so the address calls are
      // authenticated. login() below is a separate concern, run only to
      // establish the real user session when autoLogin is requested.
      if (registerAccessToken) {
        graphqlClient.setAccessToken(registerAccessToken);
        onAuthHeaderUpdate?.(registerAccessToken);
      }

      if (input.street && companyId) {
        const invoiceAddress: CompanyAddressCreateInput = {
          firstName: input.firstName,
          lastName: input.lastName,
          ...(input.gender && { gender: input.gender }),
          street: input.street,
          number: input.number,
          numberExtension: input.numberExtension,
          postalCode: input.postalCode ?? '',
          city: input.city ?? '',
          country: input.country ?? 'NL',
          type: AddressType.invoice,
          isDefault: YesNo.Y,
          companyId,
        };
        await addressService.createCompanyAddress(invoiceAddress);

        // Determine the delivery-address payload:
        // - If "same as billing" is checked, copy the billing fields and only
        //   change `type` to `delivery` so Propeller has a dedicated delivery
        //   record for the contact.
        // - Otherwise, use the separately-entered delivery fields (skip if the
        //   user left them empty).
        if (input.sameDeliveryAsBilling) {
          const deliveryAddress: CompanyAddressCreateInput = {
            ...invoiceAddress,
            type: AddressType.delivery,
          };
          await addressService.createCompanyAddress(deliveryAddress);
        } else if (input.deliveryStreet) {
          const deliveryAddress: CompanyAddressCreateInput = {
            firstName: input.firstName,
            lastName: input.lastName,
            ...(input.gender && { gender: input.gender }),
            street: input.deliveryStreet,
            number: input.deliveryNumber,
            numberExtension: input.deliveryNumberExtension,
            postalCode: input.deliveryPostalCode ?? '',
            city: input.deliveryCity ?? '',
            country: input.deliveryCountry ?? 'NL',
            type: AddressType.delivery,
            isDefault: YesNo.Y,
            companyId,
          };
          await addressService.createCompanyAddress(deliveryAddress);
        }
      }

      if (sendWelcomeEmail && registeredContactId) {
        try {
          await userService.triggerContactSendWelcomeEmailEvent({
            contactId: registeredContactId,
            language: preferredLanguage,
            ...(configuration?.channelId && { channelId: configuration.channelId }),
          });
        } catch (e) {
          console.error('Failed to send welcome email to contact', e);
        }
      }

      if (!autoLogin || !input.password) {
        // Address creation used the register-session token (set above). The
        // caller asked not to stay logged in (or there's no password), so drop it: setAccessToken('')
        // clears the token and we notify the host to drop it.
        graphqlClient.setAccessToken('');
        onAuthHeaderUpdate?.('');
        return ok({});
      }

      // Separate concern: establish the real user session. login() re-issues a
      // session (overwriting the register-session token) and returns the viewer
      // + token for the host to persist via its afterLogin/afterRegistration.
      return await login(input.email, input.password);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Registration failed';
      error.value = msg;
      return err(msg);
    } finally {
      loading.value = false;
    }
  }

  // ── Register customer ──────────────────────────────────────────────────
  // Customer registration path:
  // registerCustomer (CustomerRegisterInput) → login → createCustomerAddress

  async function registerCustomer(
    input: RegisterCustomerInput,
    preferredLanguage = language,
    autoLogin = true,
    sendWelcomeEmail = true,
  ): Promise<Result<AuthSuccess, string>> {
    const submit = unref(onRegisterSubmit);
    if (submit) {
      return submitRegistration(
        { userType: 'Customer', input, preferredLanguage, autoLogin, sendWelcomeEmail },
        submit,
      );
    }
    loading.value = true;
    error.value = null;
    try {
      const userService = createServices(graphqlClient).user;
      const addressService = createServices(graphqlClient).address;

      const customerInput: CustomerRegisterInput = {
        customerRegisterInput: {
          email: input.email,
          ...(input.password && { password: input.password }),
          firstName: input.firstName,
          ...(input.middleName && { middleName: input.middleName }),
          lastName: input.lastName,
          ...(input.phone && { phone: input.phone }),
          ...(input.gender && { gender: input.gender }),
          primaryLanguage: preferredLanguage,
        },
        customerAttributesInput: {},
      };
      const registerResult = await userService.registerCustomer(customerInput);

      let customerId: number | undefined;
      let loginData: AuthSuccess | undefined;
      if (input.password) {
        const loginResult = await login(input.email, input.password);
        if (!loginResult.ok) return loginResult;
        loginData = loginResult.data;
        const loggedInUser = loginData.user;
        if (isCustomer(loggedInUser ?? null)) customerId = (loggedInUser as Customer).customerId;
      } else {
        // No password, so no login(): the register response carries the id and a session.
        customerId = (registerResult?.customer as unknown as Customer | undefined)?.customerId;
        const registerAccessToken = registerResult?.session?.accessToken;
        if (!customerId) throw new Error('Registration failed');
        if (input.street) {
          if (!registerAccessToken) throw new Error('Registration returned no session to create the addresses');
          graphqlClient.setAccessToken(registerAccessToken);
          onAuthHeaderUpdate?.(registerAccessToken);
        }
      }

      let addressesCreated = false;
      if (input.street && customerId) {
        const invoiceAddress: CustomerAddressCreateInput = {
          firstName: input.firstName,
          lastName: input.lastName,
          ...(input.gender && { gender: input.gender }),
          street: input.street,
          number: input.number,
          numberExtension: input.numberExtension,
          postalCode: input.postalCode ?? '',
          city: input.city ?? '',
          country: input.country ?? 'NL',
          type: AddressType.invoice,
          isDefault: YesNo.Y,
          customerId,
        };
        await addressService.createCustomerAddress(invoiceAddress);
        addressesCreated = true;

        // As with the contact flow: when "same as billing" is checked, copy the
        // billing fields into a delivery-typed record so Propeller has a
        // dedicated default delivery address. Otherwise, use the separately
        // entered delivery fields (skip if the user left them empty).
        if (input.sameDeliveryAsBilling) {
          const deliveryAddress: CustomerAddressCreateInput = {
            ...invoiceAddress,
            type: AddressType.delivery,
          };
          await addressService.createCustomerAddress(deliveryAddress);
        } else if (input.deliveryStreet) {
          const deliveryAddress: CustomerAddressCreateInput = {
            firstName: input.firstName,
            lastName: input.lastName,
            ...(input.gender && { gender: input.gender }),
            street: input.deliveryStreet,
            number: input.deliveryNumber,
            numberExtension: input.deliveryNumberExtension,
            postalCode: input.deliveryPostalCode ?? '',
            city: input.deliveryCity ?? '',
            country: input.deliveryCountry ?? 'NL',
            type: AddressType.delivery,
            isDefault: YesNo.Y,
            customerId,
          };
          await addressService.createCustomerAddress(deliveryAddress);
        }
      }

      if (sendWelcomeEmail && customerId) {
        try {
          await userService.triggerCustomerSendWelcomeEmailEvent({
            customerId,
            language: preferredLanguage,
            ...(configuration?.channelId && { channelId: configuration.channelId }),
          });
        } catch (e) {
          console.error('Failed to send welcome email to customer', e);
        }
      }

      if (!autoLogin || !loginData) {
        // Address creation needed the customerId; now drop the
        // session so the caller doesn't see this as a logged-in flow.
        graphqlClient.setAccessToken('');
        onAuthHeaderUpdate?.('');
        return ok({});
      }

      // Re-fetch the viewer so the returned user includes the just-created
      // addresses. The user object captured by login() above is a snapshot
      // taken before the addresses existed, and consumers that store it
      // (authStore, dashboard, /account/addresses) would otherwise see no
      // addresses until the next page load.
      if (addressesCreated) {
        try {
          const viewerInput: ViewerInput = {
            ...(configuration?.customerTrackAttributes?.length && {
              customerAttributesInput: { attributeDescription: { names: configuration.customerTrackAttributes } },
            }),
          };
          const refreshedViewer = await userService.getViewer(viewerInput);
          const refreshedUser = refreshedViewer as Contact | Customer;
          return ok({ ...loginData, user: refreshedUser });
        } catch {
          // Fall through to the login() result — addresses still exist
          // server-side; only the local snapshot is stale.
        }
      }
      return ok(loginData);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Registration failed';
      error.value = msg;
      return err(msg);
    } finally {
      loading.value = false;
    }
  }

  // ── Forgot password ───────────────────────────────────────────────────────

  async function forgotPassword(email: string): Promise<Result<void, string>> {
    loading.value = true;
    error.value = null;
    try {
      const userService = createServices(graphqlClient).user;
      const resetInput: PasswordResetInput = { email };
      await userService.sendPasswordResetEmail(resetInput);
      return ok(undefined);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to send reset email';
      error.value = msg;
      return err(msg);
    } finally {
      loading.value = false;
    }
  }

  return { loading, error, login, magicLogin, createMagicToken, registerContact, registerCustomer, forgotPassword };
}
