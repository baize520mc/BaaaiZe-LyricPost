/**
 * @fileoverview 歌词元数据行清理（lean 版）
 *
 * 移植自 VoiceHub `app/utils/lyric/lyricStripper.ts` 的扫描算法，去掉逐行 console 输出，
 * 直接作用于项目内部的 `{ content, time }` 结构。
 *
 * 处理典型形态：
 *   晴天 - 周杰伦 Jay Chou)
 *   词：周杰伦
 *   曲：周杰伦
 *   编曲：…
 *   （真正的歌词从这里开始）
 *   …
 *   混音：…
 *
 * 三段式判定：
 *   strict —— 命中关键词 + 分隔符（或命中正则），确定是元数据
 *   weak   —— 只带冒号/连字符，疑似元数据，不推进但不阻断
 *   none   —— 正文，作为「防火墙」停止扫描，避免把歌词中间的信息行也删掉
 */

import { keywords as DEFAULT_KEYWORDS, regexes as DEFAULT_REGEXES } from './exclude'

const STRICT_MATCH_SEPARATORS = [
  ':',
  '：',
  ',',
  '，',
  '.',
  '。',
  '!',
  '！',
  '-',
  '_',
  '(',
  '（',
  '[',
  '【',
  '{',
  '｛',
  '『',
  '「'
]

const BRACKETS: Array<[string, string]> = [
  ['(', ')'],
  ['（', '）'],
  ['【', '】'],
  ['[', ']'],
  ['{', '}'],
  ['『', '』'],
  ['「', '」']
]

const HEADER_LIMIT = { ratio: 0.2, minLines: 20, maxLines: 70 }
const FOOTER_LIMIT = { ratio: 0.2, minLines: 20, maxLines: 50 }

export interface StrippableLine {
  time: number
  content: string
}

export interface StripMetadataOptions {
  /** 歌曲名，用于识别首行「歌名 - 歌手」 */
  title?: string
  /** 歌手名 */
  artists?: string[]
  /** 额外关键词 */
  keywords?: string[]
  /** 额外正则字符串 */
  regexPatterns?: string[]
}

function calcLimit(cfg: typeof HEADER_LIMIT, total: number): number {
  const proportional = Math.ceil(total * cfg.ratio)
  return Math.min(Math.min(Math.max(proportional, cfg.minLines), cfg.maxLines), total)
}

/** 去掉首尾包裹的括号，最多 5 层，例如 (作曲: xxx) -> 作曲: xxx */
function cleanTextForCheck(text: string): string {
  let processed = text.trim()
  let changed = true
  let loop = 0

  while (changed && loop < 5) {
    changed = false
    loop++
    for (const [open, close] of BRACKETS) {
      if (!processed.startsWith(open)) continue
      if (processed.endsWith(close)) {
        processed = processed.slice(open.length, processed.length - close.length).trim()
        changed = true
        break
      }
      const closeIdx = processed.indexOf(close)
      if (closeIdx > -1) {
        const contentAfter = processed.slice(closeIdx + close.length).trim()
        if (contentAfter.length > 0) {
          processed = contentAfter
          changed = true
          break
        }
      }
    }
  }
  return processed
}

function isStrictMatch(
  text: string,
  keywords: string[],
  regexes: RegExp[]
): boolean {
  const cleaned = cleanTextForCheck(text)
  const normalized = cleaned.toLowerCase().replace(/\s+/g, '')

  for (const kw of keywords) {
    const normalizedKw = kw.toLowerCase().replace(/\s+/g, '')
    if (!normalizedKw) continue
    if (normalized.startsWith(normalizedKw)) {
      const remainder = normalized.slice(normalizedKw.length)
      if (remainder.length === 0) return true
      if (STRICT_MATCH_SEPARATORS.includes(remainder.charAt(0))) return true
      // 「录音助理：…」「混音工程：…」这类是关键词 + 后缀词 + 冒号，
      // 只要冒号离关键词不远，仍按元数据处理。
      const colonIdx = cleaned.search(/[：:]/)
      if (colonIdx > -1 && colonIdx <= normalizedKw.length + 6) return true
    }
  }

  for (const reg of regexes) {
    if (reg.test(text)) return true
  }
  return false
}

function looksLikeMetadata(text: string): boolean {
  const cleaned = cleanTextForCheck(text)
  return cleaned.includes(':') || cleaned.includes('：') || cleaned.includes('-')
}

/** 首行是否为「歌名 - 歌手」 */
function isTitleLine(text: string, title?: string, artists?: string[]): boolean {
  if (!title) return false
  const lower = text.toLowerCase()
  if (!lower.includes(title.toLowerCase())) return false
  if (!artists || artists.length === 0) return true
  return artists.some((a) => a && lower.includes(a.toLowerCase()))
}

/**
 * 剥离歌词首尾的元数据行。
 *
 * @returns 清理后的新数组（保持原对象引用与顺序）
 */
export function stripMetadataLines<T extends StrippableLine>(
  lines: readonly T[],
  options: StripMetadataOptions = {}
): T[] {
  if (!lines || lines.length === 0) return []

  const keywords = [...DEFAULT_KEYWORDS, ...(options.keywords ?? [])]
  const regexes = [...DEFAULT_REGEXES, ...(options.regexPatterns ?? [])]
    .map((p) => {
      try {
        return p.trim() ? new RegExp(p, 'i') : null
      } catch {
        return null
      }
    })
    .filter((r): r is RegExp => r !== null)

  let startIndex = 0
  if (lines.length > 0 && isTitleLine(lines[0].content, options.title, options.artists)) {
    startIndex = 1
  }

  // —— 头部扫描 ——
  const headerLimit = calcLimit(HEADER_LIMIT, lines.length)
  let lastMetadata = startIndex - 1
  for (let i = startIndex; i < headerLimit && i < lines.length; i++) {
    const text = (lines[i].content ?? '').trim()
    if (!text) continue
    const strict = isStrictMatch(text, keywords, regexes)
    const weak = !strict && looksLikeMetadata(text)
    if (!strict && !weak) break
    if (strict) lastMetadata = i
  }
  const headerCut = lastMetadata + 1

  // —— 尾部扫描 ——
  const footerLimit = calcLimit(FOOTER_LIMIT, lines.length)
  const scanEnd = Math.max(headerCut, lines.length - footerLimit)
  let firstFooter = lines.length
  for (let i = lines.length - 1; i >= scanEnd; i--) {
    const text = (lines[i].content ?? '').trim()
    if (!text) continue
    const strict = isStrictMatch(text, keywords, regexes)
    const weak = !strict && looksLikeMetadata(text)
    if (!strict && !weak) break
    if (strict) firstFooter = i
  }

  if (headerCut === 0 && firstFooter === lines.length) return [...lines]
  return lines.slice(headerCut, firstFooter)
}
