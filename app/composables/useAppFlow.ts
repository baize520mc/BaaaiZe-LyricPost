import { ref, readonly } from 'vue'

/**
 * 应用流程状态机（根路由 `/` 内部切视图，URL 恒为 `/`）
 * home → loading → editor → export
 * 模块级单例：所有组件共享同一份状态。
 */
export type AppStage = 'home' | 'loading' | 'editor' | 'export'

const currentStage = ref<AppStage>('home')

// 记录来源：选歌后进入 loading；歌词+歌曲就绪后进入 editor；导出进入 export
export const useAppFlow = () => {
  const goHome = () => {
    currentStage.value = 'home'
  }

  const goLoading = () => {
    currentStage.value = 'loading'
  }

  const goEditor = () => {
    currentStage.value = 'editor'
  }

  const goExport = () => {
    currentStage.value = 'export'
  }

  const setStage = (stage: AppStage) => {
    currentStage.value = stage
  }

  return {
    stage: readonly(currentStage),
    goHome,
    goLoading,
    goEditor,
    goExport,
    setStage
  }
}
