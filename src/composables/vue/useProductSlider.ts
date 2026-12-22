/**
 * useProductSlider (Vue) — Crossupsell/product fetch + DOM scroll tracking.
 *
 * Covers: ProductSlider component.
 *
 * Responsibilities:
 * - fetchCrossupsells: CrossupsellService with priceCalculateProductInput + extract productTo/clusterTo
 * - fetchProducts: one `category.products` batch call over `baseCategoryId`
 *   (the flat `products` resolver ignores orderlist scoping), priced per user
 * - Scroll position tracking for responsive sliding
 */

import { ref, unref, type Ref } from 'vue';
import { CrossupsellService, CrossupsellType, ProductService, ProductStatus, YesNo } from '@propeller-commerce/propeller-sdk-v2';
import type {
  GraphQLClient,
  Product,
  Cluster,
  Contact,
  Customer,
  Crossupsell,
  CrossupsellsQueryVariables,
  CategoryQueryVariables,
  CategoryProductSearchInput,
  PriceCalculateProductInput,
  FilterAvailableAttributeInput,
  MediaImageProductSearchInput,
  TransformationsInput,
} from '@propeller-commerce/propeller-sdk-v2';
import { createServices } from '@propeller-commerce/propeller-v2-core-ui';
import { resolveListingUserId } from '../shared/utils/listingUserId';
import { itemRef, recentlyViewedRef } from '../shared/utils/recentlyViewed';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface FetchCrossupsellsInput {
  productId?: number;
  clusterId?: number;
  types?: CrossupsellType[];
}

export interface UseProductSliderOptions {
  graphqlClient: GraphQLClient;
  language?: Ref<string>;
  taxZone?: string | Ref<string | undefined>;
  user?: Ref<Contact | Customer | null>;
  companyId?: Ref<number | undefined>;
  configuration?: {
    /** The channel's anonymous user — logged-out listings are scoped to it. */
    anonymousUserId?: number;
    /** Catalog root. Required for orderlist-scoped fetching — see the remarks. */
    baseCategoryId?: number;
    imageSearchFiltersGrid?: MediaImageProductSearchInput;
    imageVariantFiltersMedium?: TransformationsInput;
  };
}

export interface UseProductSliderReturn {
  products: Ref<(Product | Cluster)[]>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
  canScrollLeft: Ref<boolean>;
  canScrollRight: Ref<boolean>;
  fetchCrossupsells: (input: FetchCrossupsellsInput) => Promise<void>;
  fetchProducts: (productIds: number[], clusterIds?: number[]) => Promise<void>;
  scrollLeft: (containerEl: HTMLElement, itemWidth?: number) => void;
  scrollRight: (containerEl: HTMLElement, itemWidth?: number) => void;
  onScroll: (containerEl: HTMLElement) => void;
}

// ── Composable ────────────────────────────────────────────────────────────────

export function useProductSlider(options: UseProductSliderOptions): UseProductSliderReturn {
  const { graphqlClient, configuration = {} } = options;
  const languageRef = options.language ?? ref('NL');
  const taxZoneOf = (): string => unref(options.taxZone) || 'NL';

  const products = ref<(Product | Cluster)[]>([]) as Ref<(Product | Cluster)[]>;
  const loading = ref(false);
  const error = ref<string | null>(null);
  const canScrollLeft = ref(false);
  // Only the latest fetch may write: a slower, older response must not overwrite a newer one.
  let latestFetch = 0;
  const canScrollRight = ref(false);

  // ── Price input builder ───────────────────────────────────────────────────

  function buildPriceInput(): PriceCalculateProductInput {
    const user = options.user?.value ?? null;
    const companyId = options.companyId?.value;
    const input: PriceCalculateProductInput = { taxZone: taxZoneOf() };
    if (companyId) input.companyId = companyId;
    if (user && 'contactId' in user) input.contactId = (user as Contact).contactId;
    if (user && 'customerId' in user) input.customerId = (user as Customer).customerId;
    return input;
  }

  // ── Assortment filter ───────────────────────────────────────────────────
  // Resolves crossupsell items against the user's assortment via the same
  // `getProducts` query the listings use, and returns only the items that come
  // back (preserving the input order). Products outside the contact's
  // assortment are dropped — the backend simply omits them, exactly as it does
  // on the catalog/search pages (which scope by userId/companyId). On a query
  // failure we return the input unchanged so the slider isn't blanked.

  function resolveUserId(): number | undefined {
    return resolveListingUserId(options.user?.value ?? null, configuration);
  }

  function resolveCompanyId(): number | undefined {
    if (options.companyId?.value) return options.companyId.value;
    const user = options.user?.value ?? null;
    if (user && 'contactId' in user) return (user as Contact).company?.companyId;
    return undefined;
  }

  async function filterToAssortment(items: (Product | Cluster)[]): Promise<(Product | Cluster)[]> {
    if (!items.length) return items;

    const productIds: number[] = [];
    const clusterIds: number[] = [];
    for (const item of items) {
      if ('productId' in item && (item as Product).productId !== undefined) {
        productIds.push((item as Product).productId);
      } else if ('clusterId' in item && (item as Cluster).clusterId !== undefined) {
        clusterIds.push((item as Cluster).clusterId);
      }
    }
    if (!productIds.length && !clusterIds.length) return items;
    const statuses = [ProductStatus.A, ProductStatus.P, ProductStatus.T, ProductStatus.S];

    const lang = languageRef.value || 'NL';
    // Orderlist scoping only happens on the `category.products` resolver, so
    // verifying through the flat one let out-of-assortment crossupsells pass.
    const catId = configuration.baseCategoryId;
    if (!catId) return items;
    const userId = resolveUserId();
    const companyId = resolveCompanyId();
    const categoryProductSearchInput = {
      ...(productIds.length && { productIds }),
      ...(clusterIds.length && { clusterIds }),
      language: lang,
      page: 1,
      offset: 50,
      statuses,
      hidden: false,
      ...(userId !== undefined && { userId }),
      ...(companyId !== undefined && { companyId }),
    } as CategoryProductSearchInput;
    const filterAvailableAttributeInput: FilterAvailableAttributeInput = { isSearchable: true };
    const variables: CategoryQueryVariables = {
      categoryId: catId,
      language: lang,
      categoryProductSearchInput,
      filterAvailableAttributeInput,
      imageSearchFilters: configuration.imageSearchFiltersGrid,
      imageVariantFilters: configuration.imageVariantFiltersMedium as TransformationsInput,
    };

    try {
      const response = await createServices(graphqlClient).category.getCategory(variables);
      const resolved = ((response?.products as { items?: unknown[] } | undefined)?.items ?? []) as (Product | Cluster)[];
      // By ref, so product 7 and cluster 7 stay apart. The search answers a
      // member's productId with its cluster row, whose `products` lists every
      // member: a member counts only when it was asked for and the row doesn't
      // mark it hidden or unlisted.
      // ponytail: a member an orderlist excludes still passes when a sibling brings
      // the row back; a second query with `class: PRODUCT` would check it exactly.
      const allowed = new Set<string>();
      for (const row of resolved) {
        const own = itemRef(row);
        if (own) allowed.add(own);
        for (const m of (row as Cluster).products ?? []) {
          const listed = m.hidden !== YesNo.Y && (m.status === undefined || statuses.includes(m.status));
          const ref = listed && productIds.includes(m.productId) ? recentlyViewedRef('product', m.productId) : null;
          if (ref) allowed.add(ref);
        }
      }
      // An item counts by its own ref: a cluster needs its own row back.
      return items.filter((item) => {
        const ref = itemRef(item);
        return ref !== null && allowed.has(ref);
      });
    } catch {
      // Verification failed — don't blank the slider; show the raw crossupsells.
      return items;
    }
  }

  // ── Fetch crossupsells ────────────────────────────────────────────────────
  // fetchCrossUpsells():
  // - includes priceCalculateProductInput
  // - extracts productTo / clusterTo from each Crossupsell

  async function fetchCrossupsells(input: FetchCrossupsellsInput): Promise<void> {
    const seq = ++latestFetch;
    loading.value = true;
    error.value = null;
    try {
      const service = createServices(graphqlClient).crossupsell;
      const lang = languageRef.value || 'NL';
      const variables: CrossupsellsQueryVariables = {
        input: {
          page: 1,
          offset: 50,
          ...(input.types && input.types.length > 0 && { types: input.types }),
          ...(input.productId && { productIdsFrom: [input.productId] }),
          ...(input.clusterId && { clusterIdsFrom: [input.clusterId] }),
        },
        language: lang,
        imageSearchFilters: configuration.imageSearchFiltersGrid,
        imageVariantFilters: configuration.imageVariantFiltersMedium as TransformationsInput,
        priceCalculateProductInput: buildPriceInput(),
      };

      const result = await service.getCrossupsells(variables);
      const crossupsells: Crossupsell[] = result?.items ?? [];

      const items: (Product | Cluster)[] = [];
      for (const cu of crossupsells) {
        if (cu.productTo) items.push(cu.productTo as Product);
        else if (cu.clusterTo) items.push(cu.clusterTo as Cluster);
      }

      // Crossupsell relationships are NOT scoped to the user's assortment —
      // they can reference products/clusters the signed-in contact may not
      // order or even open (the PDP returns "not found"). Re-resolve the
      // extracted ids through the assortment-aware `getProducts` query (the
      // same one `fetchProducts` uses, scoped by userId/companyId like the
      // catalog/search listings) and keep only the items that come back, in
      // the original crossupsell order. If this verification call fails we
      // fall back to the raw items so a transient error doesn't blank the
      // slider.
      const orderable = await filterToAssortment(items);
      if (seq !== latestFetch) return;
      products.value = orderable;
    } catch (e: unknown) {
      if (seq !== latestFetch) return;
      error.value = e instanceof Error ? e.message : 'Failed to fetch crossupsells';
      products.value = [];
    } finally {
      if (seq === latestFetch) loading.value = false;
    }
  }

  // ── Fetch products (batch) ────────────────────────────────────────────────
  // fetchItems():
  // - uses ProductService.getProducts() (batch), NOT per-item getProduct()
  // - includes statuses filter and filterAvailableAttributeInput

  async function fetchProducts(productIds: number[], clusterIds: number[] = []): Promise<void> {
    if (!productIds.length && !clusterIds.length) return;
    const seq = ++latestFetch;
    loading.value = true;
    error.value = null;
    try {
      const lang = languageRef.value || 'NL';
      // Route through `category.products`, not the flat `products` resolver:
      // only the category path applies orderlist scoping, so the flat one
      // returned products outside the company's assortment, unpriced.
      const catId = configuration.baseCategoryId;
      if (!catId) {
        products.value = [];
        return;
      }
      const service = createServices(graphqlClient).category;
      const userId = resolveUserId();
      const companyId = resolveCompanyId();

      const categoryProductSearchInput = {
        ...(productIds.length && { productIds }),
        ...(clusterIds.length && { clusterIds }),
        language: lang,
        page: 1,
        offset: 50,
        statuses: [
          ProductStatus.A,
          ProductStatus.P,
          ProductStatus.T,
          ProductStatus.S,
        ],
        hidden: false,
        ...(userId !== undefined && { userId }),
        ...(companyId !== undefined && { companyId }),
      } as CategoryProductSearchInput;

      const filterAvailableAttributeInput: FilterAvailableAttributeInput = { isSearchable: true };

      const variables: CategoryQueryVariables = {
        categoryId: catId,
        language: lang,
        categoryProductSearchInput,
        priceCalculateProductInput: buildPriceInput(),
        filterAvailableAttributeInput,
        imageSearchFilters: configuration.imageSearchFiltersGrid,
        imageVariantFilters: configuration.imageVariantFiltersMedium as TransformationsInput,
      };

      const response = await service.getCategory(variables);
      if (seq !== latestFetch) return;
      const productsResponse = response?.products as { items?: unknown[] } | undefined;
      products.value = (productsResponse?.items ?? []) as (Product | Cluster)[];
    } catch (e: unknown) {
      if (seq !== latestFetch) return;
      error.value = e instanceof Error ? e.message : 'Failed to fetch products';
      products.value = [];
    } finally {
      if (seq === latestFetch) loading.value = false;
    }
  }

  // ── Scroll helpers ────────────────────────────────────────────────────────

  function onScroll(containerEl: HTMLElement): void {
    canScrollLeft.value = containerEl.scrollLeft > 0;
    canScrollRight.value =
      containerEl.scrollLeft + containerEl.clientWidth < containerEl.scrollWidth - 1;
  }

  function scrollLeft(containerEl: HTMLElement, itemWidth = 280): void {
    containerEl.scrollBy({ left: -itemWidth, behavior: 'smooth' });
  }

  function scrollRight(containerEl: HTMLElement, itemWidth = 280): void {
    containerEl.scrollBy({ left: itemWidth, behavior: 'smooth' });
  }

  return {
    products,
    loading,
    error,
    canScrollLeft,
    canScrollRight,
    fetchCrossupsells,
    fetchProducts,
    scrollLeft,
    scrollRight,
    onScroll,
  };
}
