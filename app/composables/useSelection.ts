import { readonly, ref } from 'vue'

/**
 * 歌词选中状态（模块级单例）
 * LyricSelector 写，PosterCanvas 读。
 * selectedIndices: 选中的歌词行索引（升序）
 */
const selectedIndices = ref<number[]>([])

export const useSelection = () => {
  const toggle = (index: number) => {
    const cur = selectedIndices.value
    const exists = cur.includes(index)
    if (exists) {
      selectedIndices.value = cur.filter((i) => i !== index)
    } else {
      selectedIndices.value = [...cur, index].sort((a, b) => a - b)
    }
  }

  const setSelection = (indices: number[]) => {
    selectedIndices.value = [...indices].sort((a, b) => a - b)
  }

  const clear = () => {
    selectedIndices.value = []
  }

  return {
    selectedIndices: readonly(selectedIndices),
    toggle,
    setSelection,
    clear
  }
}
