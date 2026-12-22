<template>
  <div class="quote-actions space-y-4">
    <template v-if="isExpired">
      <div
        class="propeller-quote-actions__expired text-sm text-muted-foreground bg-surface-hover/50 border border-border rounded-[var(--radius-container)] p-3"
      >
        {{ getLabel('expiredMessage', 'This quote has expired.') }}
      </div>
    </template>

    <template v-else-if="isOverLimit">
      <div
        class="propeller-quote-actions__over-limit text-sm text-muted-foreground bg-surface-hover/50 border border-border rounded-[var(--radius-container)] p-3"
      >
        {{ getLabel('overLimitMessage', 'Your authorization limit is too low to place this quote as an order. Please contact us.') }}
      </div>
    </template>

    <template v-else>
      <template v-if="showTermsAndConditions">
        <div class="flex items-center space-x-2 pt-2">
          <input
            type="checkbox"
            id="quote-actions-terms"
            class="propeller-quote-actions__checkbox h-4 w-4 rounded border-input text-primary focus:ring-primary"
            :checked="termsAccepted"
            @change="async (event) => handleTermsChange((event.target as HTMLInputElement).checked)"
          /><label for="quote-actions-terms" class="text-sm leading-none"
            ><!-- Full sentence with a {link} placeholder — see CartOverview. -->{{ termsConsentParts.before
            }}<a
              href="#"
              class="text-primary hover:underline font-medium"
              @click="async (event) => handleTermsLinkClick(event)"
              >{{ getLabel('termsLink', 'Terms and Conditions') }}</a
            >{{ termsConsentParts.after }}</label
          >
        </div>
      </template>

      <button
        type="button"
        class="propeller-quote-actions__submit flex items-center justify-center gap-2 w-full bg-primary text-primary-foreground text-center py-3 rounded-[var(--radius-container)] hover:bg-primary/80 transition font-semibold text-lg disabled:opacity-50 disabled:cursor-not-allowed mt-2"
        @click="async (event) => handleAcceptClick()"
        :disabled="isAcceptDisabled"
      >
        <template v-if="loading">
          <div
            class="propeller-quote-actions__spinner w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"
          ></div>
        </template>

        <template v-if="loading">
          {{ getLabel('processing', 'Processing...') }}
        </template>

        <template v-if="!loading">
          {{ getLabel('acceptButton', 'Accept Quotation') }}
        </template>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";

import { Order, GraphQLClient, type Contact, type Customer } from '@propeller-commerce/propeller-sdk-v2';
import { useOrders } from '../composables/vue/useOrders';
import { getLabel as _getLabel, isOverAuthorizationLimit } from '@propeller-commerce/propeller-v2-core-ui';
import { useInfraProps } from '../composables/vue/useInfraProps';

export interface QuoteActionsProps {
  /** GraphQL client for the Propeller SDK */
  graphqlClient?: GraphQLClient;

  /** The signed-in user; a purchaser above their authorization limit cannot accept. Resolved from PropellerProvider when omitted. */
  user?: Contact | Customer | null;

  /**
   * @deprecated Not used: a quote without a company is measured against the user's default company,
   * as the server checks it.
   */
  companyId?: number;

  /** The quotation for which the actions will take place */
  quote: Order;

  /** Labels used in the quote actions component */
  labels?: Record<string, string>;

  /** Action function triggered when the "Accept quotation" button is clicked.
   *  If not provided, the base implementation calls setOrderStatus on the SDK. */
  onAccept?: (quote: Order) => void;

  /** Action function triggered after the quote is accepted. Usually for navigating towards the thank you page. */
  afterAccept?: (quote: Order) => void;

  /** Show the terms and conditions acceptance */
  showTermsAndConditions?: boolean;

  /** Action when the "Terms and conditions" link is clicked */
  onTermsAndConditionsClick?: () => void;
}
interface QuoteActionsState {
  termsAccepted: boolean;
  loading: boolean;
  showTermsAndConditions: boolean;
  isAcceptDisabled: boolean;
  getLabel: (key: string, fallback: string) => string;
  handleTermsChange: (checked: boolean) => void;
  handleTermsLinkClick: (event: Event) => void;
  handleAcceptClick: () => Promise<void>;
}

const props = withDefaults(defineProps<QuoteActionsProps>(), {
  showTermsAndConditions: true,
});
const infra = useInfraProps(props);
const termsAccepted = ref<QuoteActionsState['termsAccepted']>(false);
const loading = ref<QuoteActionsState['loading']>(false);

const userRef = computed(() => null as any);
const companyRef = computed(() => undefined);
const { setQuoteStatus } = useOrders({
  graphqlClient: infra.graphqlClient!,
  user: userRef,
  companyId: companyRef,
});

const showTermsAndConditions = computed(() => {
  return props.showTermsAndConditions !== undefined ? props.showTermsAndConditions : true;
});
const isExpired = computed(() => {
  const validUntil = (props.quote as any)?.validUntil;
  if (!validUntil) return false;
  const validUntilDate = new Date(validUntil);
  if (Number.isNaN(validUntilDate.getTime())) return false;
  return validUntilDate.getTime() < Date.now();
});
// Over-limit purchaser: the quote total incl. VAT against their limit for the quote's company, as the
// server checks it: a quote without a company counts for the default company, one without a total is over.
const isOverLimit = computed(() => {
  const quote = props.quote as unknown as { companyId?: number; total?: { net?: number } } | undefined;
  if (!quote) return false;
  const user = (infra.user ?? null) as Contact | Customer | null;
  const companyId = quote.companyId ?? (user && 'company' in user ? user.company?.companyId : undefined);
  // The incl.-VAT total under both names, so any core-ui version compares incl. VAT.
  const net = typeof quote.total?.net === 'number' ? quote.total.net : Infinity;
  const measured = { total: { totalNet: net, totalGross: net } };
  return isOverAuthorizationLimit(user, companyId, measured);
});
const isAcceptDisabled = computed(() => {
  if (isOverLimit.value) return true;
  if (showTermsAndConditions.value && !termsAccepted.value) return true;
  if (loading.value) return true;
  return false;
});

function getLabel(key: string, fallback: string): ReturnType<QuoteActionsState['getLabel']> {
  return _getLabel(props.labels, key, fallback);
}
// Split the terms-consent template around {link} — see CartOverview.
const termsConsentParts = computed(() => {
  const tpl = getLabel('termsConsent', 'I agree to the {link}');
  const [before, after = ''] = tpl.split('{link}');
  return { before, after };
});
function handleTermsChange(checked: boolean): ReturnType<QuoteActionsState['handleTermsChange']> {
  termsAccepted.value = checked;
}
function handleTermsLinkClick(event: Event): ReturnType<QuoteActionsState['handleTermsLinkClick']> {
  event.preventDefault();
  if (props.onTermsAndConditionsClick) {
    props.onTermsAndConditionsClick();
  }
}
async function handleAcceptClick(): ReturnType<QuoteActionsState['handleAcceptClick']> {
  if (isAcceptDisabled.value) return;
  loading.value = true;
  try {
    if (props.onAccept) {
      props.onAccept(props.quote);
    } else if (props.quote?.id) {
      await setQuoteStatus(props.quote.id, { status: 'NEW' });
    }
    if (props.afterAccept) {
      props.afterAccept(props.quote);
    }
  } finally {
    loading.value = false;
  }
}
</script>
