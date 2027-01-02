<script setup lang="ts">
/**
 * 模板与参数面板
 * 所有改动直接写入 usePoster.config，海报预览（PosterCanvas）与导出共用同一份状态。
 */
import { computed, ref } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import TemplatePicker from '~/components/TemplatePicker.vue'
import { usePoster } from '~/composables/usePoster'
import { POSTER_LIMITS, BACKGROUND_PRESETS } from '~/utils/render/types'
import { getTemplate } from '~/utils/render/templates/index'
import type { FontWeight } from '~/utils/render/types'

const {
  config,
  size,
  hasTranslation,
  hasRoma,
  selectedCount,
  updateConfig,
  setTemplate,
  resetConfig,
  coverSource,
  coverPreviewUrl,
  loadCustomCover,
  useOnlineCover
} = usePoster()

const coverInput = ref<HTMLInputElement | null>(null)
const coverError = ref('')

const pickOnlineCover = () => {
  coverError.value = ''
  useOnlineCover()
}
const pickCustomCover = () => {
  coverError.value = ''
  coverInput.value?.click()
}
const onCustomCoverChange = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const ok = await loadCustomCover(file)
  coverError.value = ok ? '' : '请选择图片文件'
}

/** 当前模板支持的参数：不支持的设置直接不渲染（而不是显示后置灰） */
const caps = computed(() => getTemplate(config.value.templateId).caps)

const num = (e: Event) => Number((e.target as HTMLInputElement).value)

const onFontSize = (e: Event) => updateConfig({ fontSize: num(e) })
const onLineHeight = (e: Event) => updateConfig({ lineHeight: num(e) })
const onLineGap = (e: Event) => updateConfig({ lineGap: num(e) })
const onCoverRadius = (e: Event) => updateConfig({ coverRadius: num(e) })
const onCardRadius = (e: Event) => updateConfig({ cardRadius: num(e) })
const onDim = (e: Event) => updateConfig({ backgroundDim: num(e) })
const onBlur = (e: Event) => updateConfig({ backgroundBlur: num(e) })

/** 纯色背景：预设色板（第一个为「从封面取色」，color 为空字符串） */
const solidPresets = BACKGROUND_PRESETS
const isCustomSolid = computed(
  () =>
    !!config.value.solidColor &&
    !BACKGROUND_PRESETS.some(
      (p) => p.color.toLowerCase() === config.value.solidColor.toLowerCase()
    )
)
const pickSolid = (color: string) =>
  updateConfig({ backgroundMode: 'solid', solidColor: color })
const onCustomColor = (e: Event) =>
  updateConfig({
    backgroundMode: 'solid',
    solidColor: (e.target as HTMLInputElement).value.toUpperCase()
  })
const toggleAutoFont = () => updateConfig({ autoFontSize: !config.value.autoFontSize })
const toggleCover = () => updateConfig({ showCover: !config.value.showCover })
const toggleSong = () => updateConfig({ showSong: !config.value.showSong })
const toggleAlbum = () => updateConfig({ showAlbum: !config.value.showAlbum })
const toggleTranslation = () => updateConfig({ showTranslation: !config.value.showTranslation })
const toggleRoma = () => updateConfig({ showRoma: !config.value.showRoma })

const WEIGHTS: { value: FontWeight; label: string }[] = [
  { value: 300, label: '细' },
  { value: 400, label: '常' },
  { value: 500, label: '中' },
  { value: 600, label: '粗' }
]

const ALIGNS = [
  { value: 'left', icon: 'align-left', label: '左对齐' },
  { value: 'center', icon: 'align-center', label: '居中' },
  { value: 'right', icon: 'align-right', label: '右对齐' }
] as const
</script>

<template>
  <div class="param-panel">
    <div class="panel-head">
      <span class="head-meta">已选 {{ selectedCount }} 行</span>
      <button class="reset-btn" title="恢复默认参数" @click="resetConfig">
        <AppIcon name="reset" :size="14" />
        <span>恢复默认</span>
      </button>
    </div>

    <div class="panel-grid">
      <!-- 模板 -->
      <section class="group">
        <div class="group-title">模板</div>
        <TemplatePicker
          :model-value="config.templateId"
          :cover-url="coverPreviewUrl"
          @update:model-value="setTemplate"
        />
        <div class="row row--canvas">
          <span class="label">当前画布</span>
          <span class="value value--wide">{{ size.width }} × {{ size.height }}</span>
        </div>
      </section>

      <!-- 歌词排版 -->
      <section class="group">
        <div class="group-title">歌词排版</div>

        <div class="row">
          <span class="label">自动字号</span>
          <div class="row-control">
            <button
              class="switch"
              :class="{ on: config.autoFontSize }"
              role="switch"
              :aria-checked="config.autoFontSize"
              aria-label="自动字号"
              @click="toggleAutoFont"
            >
              <span class="knob" />
            </button>
          </div>
        </div>

        <div class="row" :class="{ dim: config.autoFontSize }">
          <span class="label">字号</span>
          <div class="row-control">
            <input
              type="range"
              :min="POSTER_LIMITS.fontSize.min"
              :max="POSTER_LIMITS.fontSize.max"
              :value="config.fontSize"
              :disabled="config.autoFontSize"
              aria-label="歌词字号"
              @input="onFontSize"
            />
            <span class="value">{{ config.fontSize }}</span>
          </div>
        </div>

        <div class="row">
          <span class="label">行距</span>
          <div class="row-control">
            <input
              type="range"
              :min="POSTER_LIMITS.lineHeight.min"
              :max="POSTER_LIMITS.lineHeight.max"
              step="0.05"
              :value="config.lineHeight"
              aria-label="行距"
              @input="onLineHeight"
            />
            <span class="value">{{ config.lineHeight.toFixed(2) }}</span>
          </div>
        </div>

        <div class="row">
          <span class="label">段间距</span>
          <div class="row-control">
            <input
              type="range"
              :min="POSTER_LIMITS.lineGap.min"
              :max="POSTER_LIMITS.lineGap.max"
              :value="config.lineGap"
              aria-label="段间距"
              @input="onLineGap"
            />
            <span class="value">{{ config.lineGap }}</span>
          </div>
        </div>

        <div class="row">
          <span class="label">字重</span>
          <div class="seg">
            <button
              v-for="w in WEIGHTS"
              :key="w.value"
              class="seg-btn"
              :class="{ active: config.fontWeight === w.value }"
              @click="updateConfig({ fontWeight: w.value })"
            >
              {{ w.label }}
            </button>
          </div>
        </div>

        <div class="row">
          <span class="label">对齐</span>
          <div class="seg">
            <button
              v-for="a in ALIGNS"
              :key="a.value"
              class="seg-btn seg-btn--icon"
              :class="{ active: config.textAlign === a.value }"
              :aria-label="a.label"
              :title="a.label"
              @click="updateConfig({ textAlign: a.value })"
            >
              <AppIcon :name="a.icon" :size="15" />
            </button>
          </div>
        </div>
      </section>

      <!-- 显示元素 -->
      <section class="group">
        <div class="group-title">显示元素</div>

        <div v-if="caps.coverSwitch" class="row">
          <span class="label">封面</span>
          <button
            class="switch"
            :class="{ on: config.showCover }"
            role="switch"
            :aria-checked="config.showCover"
            aria-label="显示封面"
            @click="toggleCover"
          >
            <span class="knob" />
          </button>
        </div>

        <div v-if="caps.coverRadius" class="row" :class="{ dim: !config.showCover }">
          <span class="label">封面圆角</span>
          <div class="row-control">
            <input
              type="range"
              :min="POSTER_LIMITS.coverRadius.min"
              :max="POSTER_LIMITS.coverRadius.max"
              :value="config.coverRadius"
              :disabled="!config.showCover"
              aria-label="封面圆角"
              @input="onCoverRadius"
            />
            <span class="value">{{ config.coverRadius }}</span>
          </div>
        </div>

        <div class="row" :class="{ dim: !config.showCover }">
          <span class="label">封面来源</span>
          <div class="seg">
            <button
              class="seg-btn"
              :class="{ active: coverSource === 'online' }"
              :disabled="!config.showCover"
              @click="pickOnlineCover"
            >
              在线获取
            </button>
            <button
              class="seg-btn"
              :class="{ active: coverSource === 'custom' }"
              :disabled="!config.showCover"
              @click="pickCustomCover"
            >
              自定义
            </button>
          </div>
          <input
            ref="coverInput"
            class="cover-file"
            type="file"
            accept="image/*"
            aria-label="选择本地封面"
            @change="onCustomCoverChange"
          />
        </div>
        <p v-if="coverError" class="cover-error">{{ coverError }}</p>

        <div class="row">
          <span class="label">歌名 / 歌手</span>
          <button
            class="switch"
            :class="{ on: config.showSong }"
            role="switch"
            :aria-checked="config.showSong"
            aria-label="显示歌名"
            @click="toggleSong"
          >
            <span class="knob" />
          </button>
        </div>

        <div class="row" :class="{ dim: !config.showSong }">
          <span class="label">专辑</span>
          <button
            class="switch"
            :class="{ on: config.showAlbum && config.showSong }"
            role="switch"
            :aria-checked="config.showAlbum && config.showSong"
            :disabled="!config.showSong"
            aria-label="显示专辑"
            @click="toggleAlbum"
          >
            <span class="knob" />
          </button>
        </div>

        <div class="row" :class="{ dim: !hasTranslation }">
          <span class="label">翻译</span>
          <button
            class="switch"
            :class="{ on: config.showTranslation && hasTranslation }"
            role="switch"
            :aria-checked="config.showTranslation && hasTranslation"
            :disabled="!hasTranslation"
            :title="hasTranslation ? '' : '当前歌曲无翻译歌词'"
            aria-label="显示翻译"
            @click="toggleTranslation"
          >
            <span class="knob" />
          </button>
        </div>

        <div class="row" :class="{ dim: !hasRoma }">
          <span class="label">罗马音</span>
          <button
            class="switch"
            :class="{ on: config.showRoma && hasRoma }"
            role="switch"
            :aria-checked="config.showRoma && hasRoma"
            :disabled="!hasRoma"
            :title="hasRoma ? '' : '当前歌曲无罗马音歌词'"
            aria-label="显示罗马音"
            @click="toggleRoma"
          >
            <span class="knob" />
          </button>
        </div>
      </section>

      <!-- 背景与卡片（模板不支持时整组不渲染） -->
      <section v-if="caps.background || caps.cardRadius" class="group">
        <div class="group-title">背景与卡片</div>

        <div v-if="caps.background" class="row">
          <span class="label">背景</span>
          <div class="seg">
            <button
              class="seg-btn"
              :class="{ active: config.backgroundMode === 'gradient' }"
              @click="updateConfig({ backgroundMode: 'gradient' })"
            >
              渐变
            </button>
            <button
              class="seg-btn"
              :class="{ active: config.backgroundMode === 'blur' }"
              @click="updateConfig({ backgroundMode: 'blur' })"
            >
              模糊封面
            </button>
            <button
              class="seg-btn"
              :class="{ active: config.backgroundMode === 'solid' }"
              @click="updateConfig({ backgroundMode: 'solid' })"
            >
              纯色
            </button>
          </div>
        </div>

        <div v-if="caps.background && config.backgroundMode === 'solid'" class="row">
          <span class="label">颜色</span>
          <div class="swatches">
            <button
              v-for="p in solidPresets"
              :key="p.id"
              class="swatch"
              :class="{ active: config.solidColor === p.color, 'swatch--auto': !p.color }"
              :style="p.color ? { background: p.color } : undefined"
              :title="p.label"
              :aria-label="p.label"
              @click="pickSolid(p.color)"
            >
              <span v-if="!p.color" class="swatch-letter">A</span>
            </button>

            <label
              class="swatch swatch--custom"
              :class="{ active: isCustomSolid }"
              :style="isCustomSolid ? { background: config.solidColor } : undefined"
              title="自定义颜色"
            >
              <input
                type="color"
                :value="config.solidColor || '#9FB1C2'"
                aria-label="自定义背景色"
                @input="onCustomColor"
              />
              <span v-if="!isCustomSolid" class="swatch-plus">+</span>
            </label>
          </div>
        </div>

        <div v-if="caps.background" class="row">
          <span class="label">压暗</span>
          <div class="row-control">
            <input
              type="range"
              :min="POSTER_LIMITS.backgroundDim.min"
              :max="POSTER_LIMITS.backgroundDim.max"
              step="0.05"
              :value="config.backgroundDim"
              aria-label="背景压暗"
              @input="onDim"
            />
            <span class="value">{{ Math.round(config.backgroundDim * 100) }}%</span>
          </div>
        </div>

        <div
          v-if="caps.background"
          class="row"
          :class="{ dim: config.backgroundMode !== 'blur' }"
        >
          <span class="label">模糊</span>
          <div class="row-control">
            <input
              type="range"
              :min="POSTER_LIMITS.backgroundBlur.min"
              :max="POSTER_LIMITS.backgroundBlur.max"
              :value="config.backgroundBlur"
              :disabled="config.backgroundMode !== 'blur'"
              aria-label="背景模糊"
              @input="onBlur"
            />
            <span class="value">{{ config.backgroundBlur }}</span>
          </div>
        </div>

        <div v-if="caps.cardRadius" class="row">
          <span class="label">卡片圆角</span>
          <div class="row-control">
            <input
              type="range"
              :min="POSTER_LIMITS.cardRadius.min"
              :max="POSTER_LIMITS.cardRadius.max"
              :value="config.cardRadius"
              aria-label="卡片圆角"
              @input="onCardRadius"
            />
            <span class="value">{{ config.cardRadius }}</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.param-panel {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  padding: var(--spacing-md);
}

.panel-head {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
}
.head-meta {
  font-size: 12px;
  color: var(--text-quaternary);
  font-variant-numeric: tabular-nums;
}
.reset-btn {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-tertiary);
  color: var(--text-tertiary);
  font-size: 12px;
  transition: background var(--transition-fast), color var(--transition-fast);
}
.reset-btn:hover {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}

.panel-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--spacing-md);
  align-items: stretch;
}

/* 宽屏两列：模板+背景 一行、歌词+显示 一行，同排高度接近，避免长条空白 */
@media (min-width: 760px) {
  .panel-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .group:nth-child(1) {
    order: 1;
  }
  .group:nth-child(4) {
    order: 2;
  }
  .group:nth-child(2) {
    order: 3;
  }
  .group:nth-child(3) {
    order: 4;
  }
}

.group {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 14px 16px 16px;
  background: var(--bg-tertiary);
  border-radius: var(--radius-md);
}
.group-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-quaternary);
  letter-spacing: 0.04em;
  margin-bottom: 2px;
}
/* 「当前画布」与模板缩略图拉开层次 */
.row--canvas {
  margin-top: 3px;
  padding-top: 12px;
  border-top: 1px solid var(--border-tertiary);
}

.row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  min-height: 30px;
}
.label {
  flex: 0 0 68px;
  font-size: 13px;
  color: var(--text-secondary);
  white-space: nowrap;
}
.row-control {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-left: auto;
}
.value {
  min-width: 44px;
  text-align: right;
  font-size: 12px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.value--wide {
  min-width: 0;
  font-size: 12.5px;
  color: var(--text-secondary);
}
.dim {
  opacity: 0.4;
}

input[type='range'] {
  -webkit-appearance: none;
  appearance: none;
  width: 96px;
  height: 4px;
  border-radius: 2px;
  background: var(--bg-quaternary);
  outline: none;
  cursor: pointer;
}
input[type='range']::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
}
input[type='range']:disabled {
  cursor: default;
}

.seg {
  display: flex;
  gap: 3px;
  /* 横向不留内边距，最右侧按钮的选中底色与其他控件右缘对齐 */
  padding: 3px 0;
  border-radius: 8px;
  background: var(--bg-primary);
  max-width: 100%;
}
/* 直接放在行里的分段控件也靠右，与其他控件右边缘对齐 */
.row > .seg {
  margin-left: auto;
}
/* 开关与只读数值同样靠右 */
.row > .switch,
.row > .value {
  margin-left: auto;
}
.seg-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  min-height: 30px;
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-tertiary);
  transition: background var(--transition-fast), color var(--transition-fast);
}
.seg-btn:hover {
  color: var(--text-primary);
}
.seg-btn.active {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}
.seg-btn:disabled {
  cursor: default;
}
.seg-btn--icon {
  padding: 6px 8px;
}

.cover-file {
  display: none;
}
.cover-error {
  font-size: 12px;
  color: var(--color-error);
}

.switch {
  position: relative;
  flex-shrink: 0;
  width: 40px;
  height: 22px;
  border-radius: 11px;
  background: var(--bg-quaternary);
  transition: background var(--transition-fast);
}
/* 扩大点击热区（视觉尺寸不变） */
.switch::after {
  content: '';
  position: absolute;
  inset: -11px -8px;
}
.switch.on {
  background: var(--primary);
}
.switch:disabled {
  cursor: default;
}
.knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
  transition: transform var(--transition-fast);
}
.switch.on .knob {
  transform: translateX(18px);
}

/* 纯色背景色板 */
.swatches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.swatch {
  position: relative;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--border-secondary);
  background: var(--bg-tertiary);
  transition: box-shadow var(--transition-fast), transform var(--transition-fast);
}
.swatch:hover {
  transform: scale(1.06);
}
.swatch.active {
  box-shadow: 0 0 0 2px var(--bg-secondary), 0 0 0 3px var(--primary);
}
/* 第一个：从封面取色 */
.swatch--auto {
  background: conic-gradient(from 210deg, #c98d7d, #aebba8, #9fb1c2, #24272c, #f2ebe0, #c98d7d);
  color: rgba(0, 0, 0, 0.62);
}
.swatch-letter {
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
}
.swatch--custom {
  border-style: dashed;
  border-color: var(--border-quaternary);
  color: var(--text-tertiary);
}
.swatch--custom input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  opacity: 0;
  cursor: pointer;
}
.swatch-plus {
  font-size: 14px;
  line-height: 1;
  pointer-events: none;
}

.text-input {
  width: 100%;
  min-height: 40px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--bg-primary);
  border: 1px solid var(--border-tertiary);
  color: var(--text-primary);
  font-size: 13px;
  line-height: 1.4;
}
.text-input:focus {
  outline: none;
  border-color: var(--primary);
}
</style>
