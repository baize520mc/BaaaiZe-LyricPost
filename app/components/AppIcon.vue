<script setup lang="ts">
import { computed } from 'vue'

/**
 * 应用图标组件：内联 humbleicons（https://github.com/zraly/humbleicons，MIT）
 * stroke 风格（stroke=currentColor / stroke-width 2 / viewBox 0 0 24 24 / fill none）。
 * 缺失的图标在 iconoir（https://github.com/iconoir-icons/iconoir）补充。
 */
const props = defineProps<{
  name: string
  size?: number
}>()

interface IconPath {
  d: string
  strokeLinecap?: 'round' | 'butt' | 'square'
  strokeLinejoin?: 'round' | 'miter' | 'bevel'
}

const ICONS: Record<string, IconPath[]> = {
  'arrow-left': [{ d: 'M20 12H4m0 0l6-6m-6 6l6 6' }],
  search: [
    { d: 'M20 20L14 14' },
    {
      d: 'M15 9.5C15 12.5376 12.5376 15 9.5 15C6.46243 15 4 12.5376 4 9.5C4 6.46243 6.46243 4 9.5 4C12.5376 4 15 6.46243 15 9.5Z'
    }
  ],
  download: [
    {
      d: 'M12 11.5V20m0 0l3-3m-3 3l-3-3M8 7.036a3.484 3.484 0 011.975.99M17.5 14c1.519 0 2.5-1.231 2.5-2.75 0-1.265-.854-2.33-2.016-2.65A5 5 0 008.37 7.108a3.5 3.5 0 00-1.87 6.746'
    }
  ],
  'music-note': [
    {
      d: 'M9 18c0 1.105-1.12 2-2.5 2S4 19.105 4 18s1.12-2 2.5-2 2.5.895 2.5 2zm0 0V7l11-3v11m0 0c0 1.105-1.12 2-2.5 2s-2.5-.895-2.5-2 1.12-2 2.5-2 2.5.895 2.5 2z',
      strokeLinejoin: 'round'
    }
  ],
  image: [
    {
      d: 'm21 17-3.293-3.293a1 1 0 0 0-1.414 0l-.586.586a1 1 0 0 1-1.414 0l-2.879-2.879a2 2 0 0 0-2.828 0L3 17M21 5v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1Zm-5 3a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'
    }
  ],
  text: [{ d: 'M12 20V4m7 2V4H5v2m9 14h-4' }],
  play: [
    {
      d: 'M7 17.259V6.741a1 1 0 0 1 1.504-.864l9.015 5.26a1 1 0 0 1 0 1.727l-9.015 5.259A1 1 0 0 1 7 17.259Z'
    }
  ],
  pause: [{ d: 'M6 6h4v12H6V6ZM14 6h4v12h-4V6Z', strokeLinecap: 'butt', strokeLinejoin: 'round' }],
  'chevron-down': [{ d: 'M5 10l7 7 7-7' }],
  check: [{ d: 'M5 13l4 4L19 7' }],
  x: [{ d: 'M6 6l12 12M18 6L6 18' }],
  'log-in': [{ d: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3' }],
  'qr-code': [
    { d: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z' },
    { d: 'M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z' }
  ],
  'alert-circle': [
    { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
    { d: 'M12 8v5M12 16v.01' }
  ],
  reset: [{ d: 'M20 11a8 8 0 1 0-2.34 5.66M20 5v6h-6' }],
  'align-left': [{ d: 'M4 6h16M4 12h10M4 18h13' }],
  'align-center': [{ d: 'M4 6h16M7 12h10M6 18h12' }],
  'align-right': [{ d: 'M4 6h16M10 12h10M7 18h13' }],
  sliders: [
    { d: 'M4 8h8M16 8h4' },
    { d: 'M4 16h4M12 16h8' },
    { d: 'M16 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0' },
    { d: 'M12 16a2 2 0 1 1-4 0 2 2 0 0 1 4 0' }
  ],
  menu: [{ d: 'M4 7h16M4 12h16M4 17h16' }],
  grid: [
    { d: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' }
  ],
  folder: [
    { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }
  ],
  list: [
    { d: 'M8 6h12M8 12h12M8 18h12' },
    { d: 'M4 6h.01M4 12h.01M4 18h.01' }
  ],
  'log-out': [
    { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9' }
  ],
  trash: [
    { d: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6' }
  ],
  copy: [{ d: 'M8 8h12v12H8zM16 8V4H4v12h4' }],
  clock: [
    { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
    { d: 'M12 7v5l3 2' }
  ],
  'chevron-right': [{ d: 'M9 6l6 6-6 6' }],
  'chevron-left': [{ d: 'M15 6l-6 6 6 6' }]
}

const paths = computed(() => ICONS[props.name] ?? [])
const px = computed(() => props.size ?? 20)
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    :width="px"
    :height="px"
    fill="none"
    viewBox="0 0 24 24"
    aria-hidden="true"
    class="app-icon"
  >
    <path
      v-for="(p, i) in paths"
      :key="i"
      :d="p.d"
      stroke="currentColor"
      stroke-width="2"
      :stroke-linecap="p.strokeLinecap ?? 'round'"
      :stroke-linejoin="p.strokeLinejoin ?? 'round'"
    />
  </svg>
</template>

<style scoped>
.app-icon {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: middle;
}
</style>
