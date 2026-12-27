import { logSourceFailure } from '~~/server/utils/admin/logs'

const AMLL_API = 'https://api.amll.dev/v1/lyrics'
const TIMEOUT_MS = 10000

/**
 * AMLL 歌词代理
 * - musicName：搜索候选列表（JSON）
 * - id / ncmMusicId / qqMusicId：获取 TTML 原文（JSON 文本，404 原样透传）
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
  const musicName = str(query.musicName)
  const id = str(query.id)
  const ncmMusicId = str(query.ncmMusicId)
  const qqMusicId = str(query.qqMusicId)

  const fail = (stage: string, reason: string, song: string) => {
    logSourceFailure(event, { platform: 'amll', stage, reason, song })
    throw createError({ statusCode: 502, message: 'AMLL 歌词接口不可用' })
  }

  if (musicName) {
    try {
      const resp = await fetch(`${AMLL_API}/search?musicName=${encodeURIComponent(musicName)}&pageSize=50`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      if (!resp.ok) fail('歌词搜索', `接口返回 ${resp.status}`, musicName)
      return await resp.text()
    } catch (e: any) {
      if (e?.statusCode) throw e
      fail('歌词搜索', e?.message || '网络错误', musicName)
    }
  }

  let paramKey = ''
  let paramValue = ''
  if (id) {
    paramKey = 'id'
    paramValue = id
  } else if (ncmMusicId) {
    paramKey = 'ncmMusicId'
    paramValue = ncmMusicId
  } else if (qqMusicId) {
    paramKey = 'qqMusicId'
    paramValue = qqMusicId
  } else {
    throw createError({ statusCode: 400, message: '缺少 AMLL 查询参数' })
  }

  try {
    const resp = await fetch(`${AMLL_API}/get?${paramKey}=${encodeURIComponent(paramValue)}`, {
      headers: { Accept: '*/*' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    if (resp.status === 404) {
      setResponseStatus(event, 404)
      return ''
    }
    if (!resp.ok) fail('歌词获取', `接口返回 ${resp.status}`, paramValue)
    return await resp.text()
  } catch (e: any) {
    if (e?.statusCode) throw e
    fail('歌词获取', e?.message || '网络错误', paramValue)
  }
})
