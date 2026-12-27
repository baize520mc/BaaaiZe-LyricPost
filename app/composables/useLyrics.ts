import { readonly, ref } from 'vue'
import { cleanTTMLTranslations, parseQRCLyric, parseSmartLrc } from '~/utils/lyric/lyricParser'
import { parseTTML, parseYrc } from '@applemusic-like-lyrics/lyric'
import { stripMetadataLines } from '~/utils/lyric/stripMetadata'
import { useMusicSources, type LyricResultData, type LyricVersionRaw, type UnifiedSong } from './useMusicSources'
import { useSelection } from './useSelection'

export interface ParsedLyricLine {
  time: number
  content: string
  words?: Array<{
    time: number
    duration: number
    content: string
  }>
}

type ParsedLyricWord = NonNullable<ParsedLyricLine['words']>[number]

/**
 * 将 @applemusic-like-lyrics/lyric 返回的 lines 统一转换为 ParsedLyricLine[]
 */
const convertLibraryLines = (lines: any[]): ParsedLyricLine[] => {
  return lines
    .map((line): ParsedLyricLine | null => {
      const words: ParsedLyricWord[] | undefined = Array.isArray(line?.words)
        ? line.words
            .map((word: any): ParsedLyricWord | null => {
              const startTime = typeof word?.startTime === 'number' ? word.startTime : 0
              const endTime =
                typeof word?.endTime === 'number'
                  ? word.endTime
                  : startTime + (typeof word?.duration === 'number' ? word.duration : 0)
              const content =
                typeof word?.word === 'string' ? word.word : String(word?.content ?? '')
              if (!content) return null
              return { time: startTime, duration: Math.max(endTime - startTime, 0), content }
            })
            .filter((w): w is ParsedLyricWord => w !== null)
        : undefined

      const content =
        words?.map((w) => w.content).join('') ||
        (typeof line?.content === 'string' ? line.content : '')

      const time = typeof line?.startTime === 'number' ? line.startTime : (line?.time ?? 0)

      if (!content && (!words || words.length === 0)) return null
      return { time, content, words: words && words.length > 0 ? words : undefined }
    })
    .filter((l): l is ParsedLyricLine => l !== null)
    .sort((a, b) => a.time - b.time)
}

const hasWordByWord = (lines: ParsedLyricLine[]): boolean =>
  lines.some((l) => (l.words?.length ?? 0) > 1)

/**
 * 解析单段文本为歌词行，优先级 TTML > QRC > YRC(JSON) > SmartLrc
 */
const parseFlexibleLyrics = (text: string): { lines: ParsedLyricLine[]; wordByWord: boolean } => {
  const raw = text?.trim()
  if (!raw) return { lines: [], wordByWord: false }

  if (raw.startsWith('<')) {
    try {
      const parsed = parseTTML(cleanTTMLTranslations(raw))
      const ttmlLines = convertLibraryLines((parsed as any)?.lines ?? [])
      if (ttmlLines.length > 0) {
        return { lines: ttmlLines, wordByWord: hasWordByWord(ttmlLines) }
      }
    } catch {
      // 继续 QRC
    }

    if (raw.includes('LyricContent="') || raw.includes('<lyric') || raw.includes('<LrcContent')) {
      try {
        const qrcLines = convertLibraryLines(parseQRCLyric(raw))
        if (qrcLines.length > 0) {
          return { lines: qrcLines, wordByWord: hasWordByWord(qrcLines) }
        }
      } catch {
        // 继续回退
      }
    }
  }

  if (raw.startsWith('{') || raw.trim().split('\n')[0]?.trimStart().startsWith('{')) {
    try {
      const lines = parseYrc(raw)
      if (lines && lines.length > 0) {
        const converted = convertLibraryLines(lines)
        if (converted.length > 0) {
          return { lines: converted, wordByWord: hasWordByWord(converted) }
        }
      }
    } catch {
      // 回退 SmartLrc
    }
  }

  const { lines: smartLines, format } = parseSmartLrc(raw)
  if (smartLines.length > 0) {
    const converted = convertLibraryLines(smartLines)
    return {
      lines: converted,
      wordByWord: hasWordByWord(converted) || format !== 'line'
    }
  }

  return { lines: [], wordByWord: false }
}

const parseBestLyrics = (
  candidates: Array<string | undefined | null>
): { lines: ParsedLyricLine[]; wordByWord: boolean } => {
  for (const candidate of candidates) {
    if (!candidate?.trim()) continue
    const parsed = parseFlexibleLyrics(candidate)
    if (parsed.lines.length > 0) return parsed
  }
  return { lines: [], wordByWord: false }
}

/**
 * 歌词解析与状态（lean 版）
 * 模块级单例：歌词获取、解析、当前行索引。
 */
const currentLyrics = ref<ParsedLyricLine[]>([])
const translationLyrics = ref<ParsedLyricLine[]>([])
const romaLyrics = ref<ParsedLyricLine[]>([])
const wordByWordLyrics = ref<ParsedLyricLine[]>([])
const currentLyricIndex = ref(0)
const currentTime = ref(0)
const isLoading = ref(false)
const error = ref<string | null>(null)

const showTranslation = ref(false)
const showWordByWord = ref(false)

/** 已解析好的歌词版本（同一首歌的不同来源，用户可切换） */
export type LyricVersion = {
  id: string
  label: string
  lines: ParsedLyricLine[]
  translation: ParsedLyricLine[]
  roma: ParsedLyricLine[]
  wordByWord: boolean
}

const lyricVersions = ref<LyricVersion[]>([])
const activeVersionId = ref('')

/** 最近一次请求歌词的歌曲，用于元数据行识别（「歌名 - 歌手」首行） */
let lastSongMeta: { title?: string; artists?: string[] } = {}

let currentToken = 0

/** 把一份原始歌词解析成可用版本；主歌词为空则返回 null */
function buildVersion(raw: LyricVersionRaw): LyricVersion | null {
  const parsedMain = parseBestLyrics([raw.data.ttml, raw.data.yrc, raw.data.lrc])
  if (parsedMain.lines.length === 0) return null

  // 剥离首尾的制作人员/版权等元数据行（QQ 歌词常把 credits 写进正文）
  const stripped = stripMetadataLines(parsedMain.lines, {
    title: lastSongMeta.title,
    artists: lastSongMeta.artists
  })
  const lines = stripped.length > 0 ? stripped : parsedMain.lines
  const keptStart = Math.max(parsedMain.lines.indexOf(lines[0]), 0)
  const keptEnd = keptStart + lines.length

  /**
   * 辅助层（翻译 / 罗马音）与主歌词对齐：
   * 同源同长度时按索引裁剪（能精确到行），否则按时间窗兜底。
   */
  const alignAux = (source?: string): ParsedLyricLine[] => {
    if (!source) return []
    const parsed = parseBestLyrics([source])
    if (parsed.lines.length === 0) return []
    if (parsed.lines.length === parsedMain.lines.length) {
      return parsed.lines.slice(keptStart, keptEnd)
    }
    const last = lines[lines.length - 1]
    if (!last) return []
    return parsed.lines.filter((l) => l.time >= lines[0].time && l.time <= last.time)
  }

  return {
    id: raw.id,
    label: raw.label,
    lines,
    translation: alignAux(raw.data.ytrans || raw.data.trans),
    roma: alignAux(raw.data.roma),
    wordByWord: parsedMain.wordByWord
  }
}

export const useLyrics = () => {
  /** 把某个版本设为当前歌词 */
  const applyVersion = (version: LyricVersion) => {
    currentLyrics.value = version.lines
    wordByWordLyrics.value = version.wordByWord ? version.lines : []
    showWordByWord.value = version.wordByWord
    translationLyrics.value = version.translation
    showTranslation.value = version.translation.length > 0
    romaLyrics.value = version.roma
    activeVersionId.value = version.id
    error.value = null
  }

  /** 兼容旧调用：把一份合并后的歌词当作单版本应用 */
  const applyLyricData = (lyricData?: LyricResultData | null): boolean => {
    if (!lyricData) return false
    const version = buildVersion({ id: 'merged', label: '歌词', platform: 'amll', data: lyricData })
    if (!version) return false
    lyricVersions.value = [version]
    applyVersion(version)
    return true
  }

  const fetchLyrics = async (song: UnifiedSong): Promise<boolean> => {
    const token = ++currentToken
    isLoading.value = true
    error.value = null
    lastSongMeta = { title: song.title, artists: song.artist ? [song.artist] : [] }
    resetState()

    try {
      const { getLyricVersions } = useMusicSources()
      const raws = await getLyricVersions(song)

      if (token !== currentToken) return false

      const built = raws
        .map((raw) => buildVersion(raw))
        .filter((v): v is LyricVersion => v !== null)

      if (built.length === 0) {
        error.value = '未获取到歌词'
        return false
      }

      lyricVersions.value = built
      applyVersion(built[0])
      return true
    } catch (e: any) {
      if (token !== currentToken) return false
      error.value = e?.message || '获取歌词失败'
      resetState()
      return false
    } finally {
      if (token === currentToken) isLoading.value = false
    }
  }

  const resetState = () => {
    currentLyrics.value = []
    translationLyrics.value = []
    romaLyrics.value = []
    wordByWordLyrics.value = []
    currentLyricIndex.value = 0
    showTranslation.value = false
    showWordByWord.value = false
    lyricVersions.value = []
    activeVersionId.value = ''
  }

  const clearLyrics = () => {
    currentToken++
    resetState()
    currentTime.value = 0
    error.value = null
  }

  /** 切换歌词版本：行数与原文都会变，旧的选中行一并清掉 */
  const setLyricVersion = (id: string) => {
    if (id === activeVersionId.value) return
    const version = lyricVersions.value.find((v) => v.id === id)
    if (!version) return
    applyVersion(version)
    currentLyricIndex.value = 0
    useSelection().clear()
  }

  const updateCurrentLyricIndex = (time: number) => {
    currentTime.value = time
    const list = currentLyrics.value
    if (list.length === 0) return
    let lo = 0
    let hi = list.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (list[mid].time <= time) lo = mid
      else hi = mid - 1
    }
    if (currentLyricIndex.value !== lo) currentLyricIndex.value = lo
  }

  const seekToLyricLine = (index: number): number => {
    if (index >= 0 && index < currentLyrics.value.length) {
      return currentLyrics.value[index].time / 1000
    }
    return 0
  }

  return {
    currentLyrics: readonly(currentLyrics),
    translationLyrics: readonly(translationLyrics),
    romaLyrics: readonly(romaLyrics),
    wordByWordLyrics: readonly(wordByWordLyrics),
    currentLyricIndex: readonly(currentLyricIndex),
    currentTime: readonly(currentTime),
    isLoading: readonly(isLoading),
    error: readonly(error),
    showTranslation,
    showWordByWord,
    lyricVersions: readonly(lyricVersions),
    activeVersionId: readonly(activeVersionId),
    fetchLyrics,
    applyLyricData,
    setLyricVersion,
    updateCurrentLyricIndex,
    seekToLyricLine,
    clearLyrics,
    resetState,
    parseFlexibleLyrics,
    convertLibraryLines
  }
}
