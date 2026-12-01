<script setup lang="ts">
defineProps<{
  type:
    | 'seat'
    | 'wall'
    | 'door'
    | 'window'
    | 'label'
    | 'aisle'
    | 'zone'
    | 'board'
    | 'service'
    | 'table'
    | 'table-group'
    | 'shelf'
}>()
</script>

<template>
  <svg
    class="layout-tool-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="type === 'seat'">
      <path d="M5 12V7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5V12" />
      <path d="M5 11.5a2.5 2.5 0 0 0-2.5 2.5v3h19v-3a2.5 2.5 0 0 0-2.5-2.5Z" />
      <path d="M6 17v3M18 17v3" />
    </template>
    <template v-else-if="type === 'wall'">
      <rect x="3" y="7" width="18" height="10" rx="1.5" />
      <path d="M9 7v10M15 7v10M3 12h18" />
    </template>
    <template v-else-if="type === 'door'">
      <path d="M3 21h18M6 21V4h9v17M6 21h9" />
      <path d="M15 5.5 20 17M15 5.5A11.5 11.5 0 0 1 20 17" />
      <circle cx="12" cy="13" r=".9" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="type === 'window'">
      <path d="M3 6h18M3 10h18M5 6v14M19 6v14M3 18h18" />
      <path d="M9 6v14M15 6v14" opacity=".55" />
    </template>
    <template v-else-if="type === 'label'">
      <path d="M4 7a2 2 0 0 1 2-2h8l6 6v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" />
      <path d="M14 5v6h6M8 13h8M8 16h5" />
    </template>
    <template v-else-if="type === 'aisle'">
      <path d="M7 4h10M5 8h14M4 12h16M5 16h14M7 20h10" stroke-dasharray="2.5 2.5" />
      <path d="m10 10 2-2 2 2M12 8v8M10 14l2 2 2-2" />
    </template>
    <template v-else-if="type === 'zone'">
      <path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4" />
      <path d="M8 9h8v6H8z" stroke-dasharray="2 2" />
    </template>
    <template v-else-if="type === 'board'">
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M8 20h8M12 16v4M6 13h12" />
    </template>
    <template v-else-if="type === 'table'">
      <rect x="3" y="6" width="18" height="11" rx="2.5" />
      <path d="M6 9h12M6 13h12M5 20v-3M9 20v-3M15 20v-3M19 20v-3" />
    </template>
    <template v-else-if="type === 'table-group'">
      <rect x="5" y="9" width="14" height="6" rx="1.5" />
      <path d="M7 5h3v4H7zM14 5h3v4h-3zM7 15h3v4H7zM14 15h3v4h-3z" />
    </template>
    <template v-else-if="type === 'shelf'">
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M8 4v16M16 4v16M4 12h16" />
      <path d="M5 6v4M6.5 6v4M10 6v4M12 6v4M17 6v4M19 6v4M5 14v4M7 14v4M10 14v4M12 14v4M17 14v4M19 14v4" />
    </template>
    <template v-else>
      <path d="M4 8h16v9H4zM7 8V5h10v3" />
      <path d="M8 12h8M8 15h5" />
      <circle cx="18" cy="5" r="2" />
    </template>
  </svg>
</template>

<style scoped>
.layout-tool-icon {
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
}
</style>
