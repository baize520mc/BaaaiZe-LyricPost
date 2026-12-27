<script setup lang="ts">
import { useAppFlow } from '~/composables/useAppFlow'
import HomeStage from '~/components/HomeStage.vue'
import LoadingStage from '~/components/LoadingStage.vue'
import EditorStage from '~/components/EditorStage.vue'
import RenderStage from '~/components/RenderStage.vue'

const { stage } = useAppFlow()
</script>

<template>
  <div class="app-root">
    <HomeStage v-if="stage === 'home'" />
    <LoadingStage v-else-if="stage === 'loading'" />
    <EditorStage v-else-if="stage === 'editor'" />
    <RenderStage v-else-if="stage === 'export'" />
  </div>
</template>

<style scoped>
.app-root {
  min-height: 100vh;
}
</style>
