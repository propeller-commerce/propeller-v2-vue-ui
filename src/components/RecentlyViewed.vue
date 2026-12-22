<template>
  <section
    v-if="items.length > 0"
    :class="['propeller-recently-viewed', containerClassName]"
    :data-count="items.length"
  >
    <ProductSlider
      v-bind="$attrs"
      :graphqlClient="graphqlClient"
      :language="language"
      :user="user"
      :companyId="companyId"
      :isAuthenticated="infra.isAuthenticated"
      :configuration="configuration"
      :taxZone="taxZone || 'NL'"
      :products="items"
      :title="_getLabel(labels, 'title', 'Recently viewed')"
      :labels="labels"
      containerClassName="propeller-recently-viewed__slider mb-12"
    >
      <template v-if="$slots.beforeItem" #beforeItem="slotProps">
        <slot name="beforeItem" v-bind="slotProps" />
      </template>
      <template v-if="$slots.afterItem" #afterItem="slotProps">
        <slot name="afterItem" v-bind="slotProps" />
      </template>
    </ProductSlider>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Cluster, Contact, Customer, GraphQLClient, Product } from '@propeller-commerce/propeller-sdk-v2';
import { getLabel as _getLabel } from '@propeller-commerce/propeller-v2-core-ui';
import ProductSlider from './ProductSlider.vue';
import { useProductSlider } from '../composables/vue/useProductSlider';
import { useInfraProps } from '../composables/vue/useInfraProps';
import { useUserPending } from '../composables/vue/useUserPending';
import {
  orderByRecentlyViewed,
  readRecentlyViewed,
  splitRecentlyViewed,
  RECENTLY_VIEWED_STORAGE_KEY,
  type RecentlyViewedRef,
} from '../composables/shared/utils/recentlyViewed';

// Other ProductSlider props and events fall through via $attrs.
export interface RecentlyViewedProps {
  /** Current product, left out of the strip. */
  productId?: number;
  /** Current cluster, left out of the strip. */
  clusterId?: number;
  /** Most items shown. Defaults to 12, which is also how many views `recordRecentlyViewed` keeps: to show more, record with a higher `max`. */
  maxItems?: number;
  /** Browser storage key. Defaults to `propeller_recently_viewed`. */
  storageKey?: string;
  /** Tax zone for price calculation. Defaults to `'NL'`. */
  taxZone?: string;
  /** Labels. Keys: title, scrollLeft, scrollRight. */
  labels?: Record<string, string>;
  /** Extra class on the outer section. */
  containerClassName?: string;
  /** Propeller SDK GraphQL client. Resolved from the provider when omitted. */
  graphqlClient?: GraphQLClient;
  /** Language for the fetch and card content. Resolved from the provider when omitted. */
  language?: string;
  /** Signed-in user; prices are theirs. Resolved from the provider when omitted. */
  user?: Contact | Customer | null;
  /** Active company; prices are theirs. Resolved from the provider when omitted. */
  companyId?: number;
  /** True when a session exists, even before `user` has loaded. Resolved from the provider when omitted. */
  isAuthenticated?: boolean;
  /** Portal configuration (baseCategoryId, urls, image filters). Resolved from the provider when omitted. */
  configuration?: any;
}

defineOptions({ inheritAttrs: false });

const props = defineProps<RecentlyViewedProps>();
const infra = useInfraProps(props);

const graphqlClient = computed(() => infra.graphqlClient as GraphQLClient);
const user = computed(() => (infra.user ?? null) as Contact | Customer | null);
const companyId = computed(() => infra.companyId as number | undefined);
const configuration = computed(() => infra.configuration);
const language = computed(() => (infra.language as string) || 'NL');

const refs = ref<RecentlyViewedRef[]>([]);

const { products, fetchProducts } = useProductSlider({
  graphqlClient: infra.graphqlClient as GraphQLClient,
  language,
  taxZone: computed(() => props.taxZone),
  user,
  companyId,
  configuration: infra.configuration as any,
});

const items = computed<(Product | Cluster)[]>(() =>
  refs.value.length
    ? orderByRecentlyViewed(products.value as (Product | Cluster)[], refs.value, {
        excludeProductId: props.productId,
        excludeClusterId: props.clusterId,
      })
    : [],
);

function load(): void {
  refs.value = readRecentlyViewed({
    excludeProductId: props.productId,
    excludeClusterId: props.clusterId,
    storageKey: props.storageKey,
    max: props.maxItems,
  });
}

const viewerId = computed(() => {
  const u = user.value as { contactId?: number; customerId?: number } | null;
  return u?.contactId ?? u?.customerId;
});

// Re-read when the viewer changes (logout clears the history) and when another
// tab changes it (`key` is null after a `localStorage.clear()`). Created before
// the fetch watcher below, so it runs first and that one sees the fresh refs.
function onStorage(e: StorageEvent): void {
  if (e.key === null || e.key === (props.storageKey ?? RECENTLY_VIEWED_STORAGE_KEY)) load();
}
onMounted(() => {
  load();
  window.addEventListener('storage', onStorage);
});
onBeforeUnmount(() => window.removeEventListener('storage', onStorage));
watch(
  () => [props.productId, props.clusterId, props.storageKey, props.maxItems, viewerId.value, infra.isAuthenticated],
  load,
);

// A session whose user is still loading would fetch anonymous prices; wait for the user.
const userPending = useUserPending(() => infra.isAuthenticated as boolean | undefined, () => infra.user);

watch(
  () => JSON.stringify([refs.value, language.value, companyId.value, viewerId.value, props.taxZone, userPending.value]),
  () => {
    if (!refs.value.length || userPending.value) return;
    const { productIds, clusterIds } = splitRecentlyViewed(refs.value);
    fetchProducts(productIds, clusterIds);
  },
);
</script>
