<script setup lang="ts">
/**
 * 模板选择器（纯展示组件）
 * 用 CSS 缩略 mock 展示各模板的版式差异：封面块位置 / 歌词条对齐 / 底部信息 / 色条。
 * mock 结构统一，版式差异由 `.mock--<templateId>` 下的样式决定。
 */
import AppIcon from '~/components/AppIcon.vue'
import { TEMPLATE_LIST } from '~/utils/render/templates/index'
import type { TemplateId } from '~/utils/render/types'

const props = defineProps<{
  modelValue: TemplateId
  /** 当前歌曲封面（缩略 mock 用，可选） */
  coverUrl?: string
}>()

const emit = defineEmits<{ (e: 'update:modelValue', id: TemplateId): void }>()

const templates = TEMPLATE_LIST
</script>

<template>
  <div class="template-picker">
    <button
      v-for="tpl in templates"
      :key="tpl.id"
      type="button"
      class="tpl"
      :class="{ 'is-active': tpl.id === props.modelValue }"
      :aria-pressed="tpl.id === props.modelValue"
      :title="`${tpl.name} · ${tpl.ratio} · ${tpl.desc}`"
      @click="emit('update:modelValue', tpl.id)"
    >
      <div class="tpl-thumb">
        <div
          class="mock"
          :class="`mock--${tpl.id}`"
          :style="{ aspectRatio: String(tpl.thumbRatio) }"
        >
          <img v-if="props.coverUrl" class="mock-bg" :src="props.coverUrl" alt="" />
          <div class="m-cover" />
          <div class="m-lines">
            <span v-for="i in tpl.previewBars" :key="i" class="m-bar" />
          </div>
          <div class="m-meta">
            <span class="m-bar m-bar--meta" />
            <span class="m-dot" />
          </div>
        </div>

        <span v-if="tpl.id === props.modelValue" class="tpl-check">
          <AppIcon name="check" :size="12" />
        </span>
      </div>

      <div class="tpl-meta">
        <span class="tpl-name">{{ tpl.name }}</span>
        <span class="tpl-ratio">{{ tpl.ratio }}</span>
      </div>
    </button>
  </div>
</template>

<style scoped>
.template-picker {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: stretch;
}

.tpl {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 0;
  background: none;
  border: none;
  cursor: pointer;
  color: inherit;
}

.tpl-thumb {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 104px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
  border: 1.5px solid var(--border-secondary);
  transition: border-color var(--transition-fast), background var(--transition-fast);
}

.tpl:hover .tpl-thumb {
  border-color: var(--border-quaternary);
  background: var(--bg-quaternary);
}

.tpl.is-active .tpl-thumb {
  border-color: var(--primary);
  background: var(--bg-quaternary);
}

.tpl-check {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--primary);
  color: #fff;
}

/* ---- 缩略 mock 通用 ---- */
.mock {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 92px;
  max-width: 100%;
  overflow: hidden;
  border-radius: 3px;
  background: linear-gradient(150deg, #4a5568 0%, #2d3542 55%, #1b2028 100%);
}

.mock-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.5;
  filter: blur(1px) saturate(1.1);
}

.m-cover,
.m-lines,
.m-meta {
  position: relative;
}

.m-bar {
  display: block;
  height: 2px;
  border-radius: 1px;
  background: rgba(255, 255, 255, 0.82);
}

.mock .m-bar:nth-child(1) {
  width: 86%;
}
.mock .m-bar:nth-child(2) {
  width: 96%;
}
.mock .m-bar:nth-child(3) {
  width: 72%;
}
.mock .m-bar:nth-child(4) {
  width: 82%;
}

/* ---- A 方卡：左上歌词 + 底部信息条 + 右下小封面 ---- */
.mock--templateA {
  justify-content: space-between;
  padding: 9px;
}

.mock--templateA .m-cover {
  position: absolute;
  right: 9px;
  bottom: 9px;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.55);
}

.mock--templateA .m-lines {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin-bottom: auto;
  width: 78%;
}

.mock--templateA .m-bar {
  height: 3px;
}

.mock--templateA .m-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-top: 5px;
  border-top: 1px solid rgba(255, 255, 255, 0.22);
}

.mock--templateA .m-meta .m-bar {
  width: 46%;
}

.mock--templateA .m-dot {
  display: none;
}

/* ---- B 竖版：满宽大封面 + 紧跟其下的左对齐歌词 + 右下信息 ---- */
.mock--templateB {
  align-items: stretch;
  padding: 6px 5px;
}

.mock--templateB .m-cover {
  flex: none;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.5);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
}

.mock--templateB .m-lines {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  margin-top: 6px;
  width: 100%;
}

.mock--templateB .m-bar {
  height: 2px;
}

.mock--templateB .m-meta {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  width: 100%;
}

.mock--templateB .m-meta .m-bar {
  width: 64%;
  background: rgba(255, 255, 255, 0.6);
}

.mock--templateB .m-dot {
  display: none;
}

/* ---- C 专辑：米白相纸 + 方形封面 + 六格调色条 + 全大写标题 ---- */
.mock--templateC {
  background: #ede9d7;
  padding: 0;
}

.mock--templateC .mock-bg {
  left: 4px;
  right: 4px;
  top: 4px;
  width: auto;
  height: 50%;
  border-radius: 0;
  opacity: 1;
  filter: none;
}

.mock--templateC .m-cover {
  position: absolute;
  left: 4px;
  right: 4px;
  top: 4px;
  height: 50%;
  border-radius: 0;
  background: rgba(70, 66, 58, 0.16);
}

/* 满宽六格调色条（颜色取自封面，从暗到亮） */
.mock--templateC::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: calc(50% + 6px);
  height: 3px;
  background: linear-gradient(
    90deg,
    #2b2724 0 20%,
    #4b4241 20% 38%,
    #8a6f6b 38% 55%,
    #c09690 55% 71%,
    #c8cbcd 71% 86%,
    #dfe2dd 86% 100%
  );
}

.mock--templateC .m-lines {
  position: absolute;
  left: 8px;
  right: 8px;
  top: calc(50% + 17px);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  width: auto;
}

.mock--templateC .m-bar {
  height: 2px;
  background: rgba(70, 66, 58, 0.42);
}

/* 第一根 = 全大写大标题，第二根 = 歌手 */
.mock--templateC .m-lines .m-bar:nth-child(1) {
  height: 6px;
  width: 84%;
  background: #1a1a17;
}

.mock--templateC .m-lines .m-bar:nth-child(2) {
  height: 3px;
  width: 46%;
  background: rgba(35, 35, 31, 0.6);
}

.mock--templateC .m-lines .m-bar:nth-child(3) {
  margin-top: 2px;
}

.mock--templateC .m-meta {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: auto;
}

.mock--templateC .m-meta .m-bar {
  width: 40%;
  background: rgba(58, 55, 47, 0.42);
}

.mock--templateC .m-dot {
  width: 12px;
  height: 2px;
  border-radius: 1px;
  background: rgba(58, 55, 47, 0.42);
}

/* ---- D 语录：居中大字歌词 + 左下封面信息 ---- */
.mock--templateD {
  padding: 6px;
}

.mock--templateD .m-lines {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
}

.mock--templateD .m-bar {
  height: 4px;
  background: rgba(255, 255, 255, 0.92);
}

.mock--templateD .m-lines .m-bar:nth-child(1) {
  width: 88%;
}
.mock--templateD .m-lines .m-bar:nth-child(2) {
  width: 72%;
}
.mock--templateD .m-lines .m-bar:nth-child(3) {
  width: 92%;
}
.mock--templateD .m-lines .m-bar:nth-child(4) {
  width: 58%;
}

.mock--templateD .m-cover {
  position: absolute;
  left: 6px;
  bottom: 6px;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.62);
}

.mock--templateD .m-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-left: 23px;
  width: calc(100% - 23px);
}

.mock--templateD .m-meta .m-bar {
  width: 34px;
  height: 3px;
  background: rgba(255, 255, 255, 0.72);
}

.mock--templateD .m-dot {
  display: none;
}

/* ---- 底部标题 ---- */
.tpl-meta {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 5px;
  font-size: 11.5px;
}

.tpl-name {
  color: var(--text-secondary);
}

.tpl.is-active .tpl-name {
  color: var(--text-primary);
  font-weight: 500;
}

.tpl-ratio {
  color: var(--text-quaternary);
  font-variant-numeric: tabular-nums;
}
</style>
