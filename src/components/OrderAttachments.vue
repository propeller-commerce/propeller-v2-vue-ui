<template>
  <div v-if="items.length > 0 && !!order?.id" :class="`propeller-order-attachments space-y-4 ${className || ''}`">
    <h2 class="propeller-order-attachments__title text-xl font-semibold">
      {{ getLabel('title', 'Attachments') }}
    </h2>
    <div class="overflow-x-auto rounded-lg border border-border bg-card shadow-sm">
      <table class="propeller-order-attachments__table w-full text-sm">
        <thead class="bg-muted/50 border-b border-border">
          <tr>
            <th class="text-left px-4 py-3 font-medium text-muted-foreground">
              {{ getLabel('colName', 'Name') }}
            </th>
            <th class="text-left px-4 py-3 font-medium text-muted-foreground">
              {{ getLabel('colType', 'Type') }}
            </th>
            <th class="text-left px-4 py-3 font-medium text-muted-foreground">
              {{ getLabel('colDate', 'Date') }}
            </th>
            <th class="px-4 py-3">
              <span class="sr-only">{{ getLabel('download', 'Download') }}</span>
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border">
          <tr v-for="item in items" :key="String(item.id)" class="propeller-order-attachments__item">
            <td class="propeller-order-attachments__name px-4 py-3 font-medium text-foreground">
              {{ attachmentName(item) }}
            </td>
            <td class="propeller-order-attachments__type px-4 py-3 text-muted-foreground">
              {{ attachmentType(item) }}
            </td>
            <td class="propeller-order-attachments__date px-4 py-3 text-muted-foreground">
              {{ formatDate(item.createdAt) }}
            </td>
            <td class="px-4 py-3 text-right">
              <a
                class="propeller-order-attachments__link inline-flex items-center gap-1.5 text-primary hover:text-primary/80 font-medium hover:underline"
                :href="getDownloadUrl(order.id, item.id, lang)"
                :aria-label="`${getLabel('download', 'Download')} ${attachmentName(item)}`"
              >
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" class="h-4 w-4" aria-hidden="true">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                    stroke-width="2"
                  />
                </svg>
                {{ getLabel('download', 'Download') }}
              </a>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { MediaAttachment, Order } from '@propeller-commerce/propeller-sdk-v2';
import {
  getLabel as _getLabel,
  getLanguageString,
  resolveLanguageEntry,
} from '@propeller-commerce/propeller-v2-core-ui';
import { useInfraProps } from '../composables/vue/useInfraProps';

export interface OrderAttachmentsProps {
  /** The order whose `media.attachments` are listed */
  order: Order;

  /** URL of the app route that checks the session and streams the file. */
  getDownloadUrl: (orderId: number, attachmentId: string | number, language: string) => string;

  /** Storefront language ('EN', 'NL', …); resolved from PropellerProvider when omitted. */
  language?: string;

  /** Keys: title, colName, colType, colDate, download, attachment, type_<TYPE>. */
  labels?: Record<string, string>;

  /** Additional CSS class for the root element */
  className?: string;
}

const props = defineProps<OrderAttachmentsProps>();
const infra = useInfraProps(props);

const items = computed<MediaAttachment[]>(() =>
  ((props.order as any)?.media?.attachments?.items || []).filter(
    (item: MediaAttachment) => item && item.id !== undefined && item.id !== null,
  ),
);
const lang = computed(() => infra.language || 'NL');

function getLabel(key: string, fallback: string): string {
  return _getLabel(props.labels, key, fallback);
}
// Last path segment after decoding: Firebase encodes the object path (`o/orders%2F7%2Ffile.pdf`).
function fileNameFromUrl(url: string | undefined): string {
  if (!url) return '';
  let path = url.split(/[?#]/)[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep the encoded path
  }
  return path.substring(path.lastIndexOf('/') + 1);
}
function attachmentName(item: MediaAttachment): string {
  return (
    getLanguageString(item.alt, lang.value)
    || getLanguageString(item.description, lang.value)
    || fileNameFromUrl(resolveLanguageEntry(item.attachments, lang.value)?.originalUrl)
    || getLabel('attachment', 'Attachment')
  );
}
function attachmentType(item: MediaAttachment): string {
  if (!item.type) return '-';
  return getLabel(`type_${item.type}`, item.type);
}
function formatDate(dateStr: string | undefined): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${d.getFullYear()}`;
}
</script>
