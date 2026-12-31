/**
 * 卡拉 OK 视频导出（纯前端，MP4 / H.264 + AAC）
 *
 * 时间轴：[startTime, endTime] 原样截取，音频与画面同段，首尾对齐、无留白。
 * 画面：把海报按 1080 宽等比缩放后逐帧重绘，逐帧把 karaoke.time 推到当前时刻
 * （逐词歌词按词推进、逐行歌词整行淡入，见 drawKaraokeBlock）。
 * 不经过服务器：解码用 WebAudio、编码用 WebCodecs、封装用 mp4-muxer。
 */
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { drawFrame, measurePoster } from '~/utils/render/drawFrame'
import type { PosterConfig, RenderState, TemplateSize } from '~/utils/render/types'
import { VIDEO_LIMITS } from '~/utils/render/types'

export interface KaraokeVideoOptions {
  /** 渲染状态：lines 为选中的整块歌词，karaoke 提供时序与高亮色（time 由本函数逐帧写） */
  state: RenderState
  config: PosterConfig
  /** 秒 */
  startTime: number
  endTime: number
  audioUrl: string
  fps: number
  /** 第一帧画成静态海报（不带 karaoke），用于让 Live 图的静止图与视频首帧一致 */
  posterFirstFrame?: boolean
  onProgress?: (progress: number, label?: string) => void
  signal?: AbortSignal
}

export interface AudioTrackInfo {
  chunks: number
  sampleRate: number
  channels: number
  /** browser = 编码器自己给了 decoderConfig；normalized = 从嵌套 ESDS 里剥出了 ASC；synthesized = 我们补的 esds；adts = 剥掉了 ADTS 头 */
  mode: 'browser' | 'normalized' | 'synthesized' | 'adts'
}

export interface KaraokeVideoResult {
  blob: Blob
  width: number
  height: number
  duration: number
  frames: number
  /** 音频轨实际写进 MP4 的数据，用于在 UI 上暴露「到底有没有声音」 */
  audio: AudioTrackInfo
}

/** 浏览器是否具备纯前端合成能力 */
export function canExportVideoClientSide(): boolean {
  return (
    typeof window !== 'undefined' &&
    'VideoEncoder' in window &&
    'AudioEncoder' in window &&
    'VideoFrame' in window &&
    'AudioData' in window &&
    typeof OffscreenCanvas !== 'undefined'
  )
}

/** 无法使用纯前端合成的原因；可用时返回 null */
export function videoExportUnavailableReason(): 'insecure' | 'unsupported' | null {
  if (typeof window === 'undefined' || canExportVideoClientSide()) return null
  return window.isSecureContext ? 'unsupported' : 'insecure'
}

/** 目标画布尺寸：宽固定 1080，高按模板比例取偶 */
export function videoFrameSize(size: TemplateSize): { width: number; height: number } {
  const width = VIDEO_LIMITS.width
  const raw = (size.height / size.width) * width
  const height = Math.max(2, Math.round(raw / 2) * 2)
  return { width, height }
}

const AVC_CANDIDATES = ['avc1.640028', 'avc1.4d0028', 'avc1.42e01f']

async function pickAvcCodec(width: number, height: number, fps: number): Promise<string | null> {
  for (const codec of AVC_CANDIDATES) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: 6_000_000,
        framerate: fps
      })
      if (support.supported) return codec
    } catch {
      // 继续试下一个
    }
  }
  return null
}

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new Error('已取消')
}

/** 取回整首歌的音频字节并解码成 AudioBuffer */
async function loadAudioBuffer(audioUrl: string, signal?: AbortSignal): Promise<AudioBuffer> {
  const proxyUrl = `/api/proxy/audio?url=${encodeURIComponent(audioUrl)}`
  const res = await fetch(proxyUrl, { signal })
  if (!res.ok) throw new Error(`音频加载失败: HTTP ${res.status}`)
  const bytes = await res.arrayBuffer()

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) throw new Error('当前浏览器不支持 WebAudio')
  // 不强行指定 48000：Safari/iOS 会忽略或拒绝，解码出来的 buffer 自带真实采样率，
  // 后面编码和封装都以 buffer.sampleRate 为准，否则会出现「有画面没声音」。
  let ctx: AudioContext
  try {
    ctx = new AudioCtx({ sampleRate: 48000 })
  } catch {
    ctx = new AudioCtx()
  }
  try {
    return await ctx.decodeAudioData(bytes)
  } finally {
    void ctx.close()
  }
}

/** 把 [start, end] 这段音频切出来（不足则补静音，保证与画面等长） */
function sliceAudio(buffer: AudioBuffer, start: number, end: number): AudioBuffer {
  const rate = buffer.sampleRate
  const channels = Math.min(2, buffer.numberOfChannels)
  const wanted = Math.max(1, Math.round((end - start) * rate))
  const out = new AudioBuffer({ length: wanted, numberOfChannels: channels, sampleRate: rate })
  for (let ch = 0; ch < channels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    const from = Math.round(start * rate)
    for (let i = 0; i < wanted; i++) {
      const idx = from + i
      dst[i] = idx >= 0 && idx < src.length ? src[idx]! : 0
    }
  }
  return out
}

/** AAC-LC 的 AudioSpecificConfig（2 字节）；编码器没给 decoderConfig 时补上 */
const AAC_FREQ_TABLE = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

function ascFromIndices(objectType: number, freqIndex: number, channels: number): Uint8Array {
  const value = (objectType << 11) | (freqIndex << 7) | (channels << 3)
  return new Uint8Array([(value >> 8) & 0xff, value & 0xff])
}

function aacAudioSpecificConfig(sampleRate: number, channels: number): Uint8Array {
  let freqIndex = AAC_FREQ_TABLE.indexOf(sampleRate)
  if (freqIndex < 0) freqIndex = 4 // 退到 44100
  return ascFromIndices(2, freqIndex, channels) // AAC-LC
}

function toBytes(source: AllowSharedBufferSource): Uint8Array {
  if (source instanceof Uint8Array) return source
  if (ArrayBuffer.isView(source)) {
    return new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
  }
  return new Uint8Array(source as ArrayBuffer)
}

/**
 * Safari 有时把整段 ES_Descriptor 当成 decoderConfig.description 传过来
 * （`03 80808022 ... 04 ... 05 02 11 90`），直接写进 mp4 会变成「esds 里套 esds」，
 * iOS/Windows 播放器报「不支持的 mp4a」。这里剥到最内层的 DecoderSpecificInfo。
 */
function normalizeAacDescription(input: Uint8Array): Uint8Array | null {
  const findDsi = (buf: Uint8Array, from: number, to: number): Uint8Array | null => {
    let i = from
    while (i + 2 <= to) {
      const tag = buf[i]!
      let len = 0
      let j = i + 1
      while (j < to && (buf[j]! & 0x80)) {
        len = (len << 7) | (buf[j]! & 0x7f)
        j++
      }
      if (j >= to) return null
      len = (len << 7) | (buf[j]! & 0x7f)
      j++
      const start = j
      const end = Math.min(to, start + len)
      if (tag === 0x05) return buf.subarray(start, end)
      // ES_Descriptor: ES_ID(2) + flags(1)；DecoderConfigDescriptor: 13 字节头
      if (tag === 0x03 || tag === 0x04) {
        const inner = findDsi(buf, start + (tag === 0x03 ? 3 : 13), end)
        if (inner) return inner
      }
      i = end
    }
    return null
  }

  if (input.length < 2) return null
  if (input[0] === 0x03 || input[0] === 0x04 || input[0] === 0x05) {
    const dsi = findDsi(input, 0, input.length)
    if (dsi && dsi.length >= 2 && dsi.length <= 5) return dsi
    if (dsi) return dsi
  }
  return input.length >= 2 && input.length <= 5 ? input : null
}

/** ADTS 头解析：某些 Safari 版本给的是带 ADTS 的 AAC，塞进 mp4 会变成「不支持的 mp4a」 */
function parseAdts(bytes: Uint8Array): {
  headerLen: number
  objectType: number
  freqIndex: number
  channels: number
  frameLen: number
} | null {
  if (bytes.length < 7) return null
  if (bytes[0] !== 0xff || (bytes[1]! & 0xf0) !== 0xf0) return null
  const protectionAbsent = bytes[1]! & 0x01
  const headerLen = protectionAbsent ? 7 : 9
  const profile = (bytes[2]! >> 6) & 0x03
  const freqIndex = (bytes[2]! >> 2) & 0x0f
  const channelConfig = ((bytes[2]! & 0x01) << 2) | ((bytes[3]! >> 6) & 0x03)
  const frameLen = ((bytes[3]! & 0x03) << 11) | (bytes[4]! << 3) | ((bytes[5]! >> 5) & 0x07)
  return { headerLen, objectType: profile + 1, freqIndex, channels: channelConfig, frameLen }
}

/** 把整段音频编码成 AAC，交给 muxer */
async function encodeAudio(
  buffer: AudioBuffer,
  muxer: Muxer<ArrayBufferTarget>,
  onProgress: (p: number) => void,
  signal?: AbortSignal
): Promise<AudioTrackInfo> {
  const sampleRate = buffer.sampleRate
  const channels = Math.min(2, buffer.numberOfChannels)
  let chunkCount = 0
  // 编码器的错误是异步回调，必须自己接住；否则会静默产出「有画面没声音」的 mp4
  let failure: Error | null = null
  // Safari 的 AudioEncoder 有时不给 decoderConfig.description，
  // 没有它 mp4 里就没有 esds —— Chrome 还能播，iOS 直接当没音轨。
  const fallbackDescription = aacAudioSpecificConfig(sampleRate, channels)
  let mode: AudioTrackInfo['mode'] = 'browser'
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      try {
        chunkCount++
        const description = meta?.decoderConfig?.description
      // 第一块：判断是不是 ADTS 封装（带 0xFFF 同步头）
      if (chunkCount === 1) {
        // copyTo 要求目标缓冲区装得下整块数据，先拷整块、只看前 2 字节
        const head = new Uint8Array(chunk.byteLength)
        chunk.copyTo(head)
        const adts = parseAdts(head)
        if (adts) {
          // 剥掉 ADTS 头，用头里的 profile/采样率/声道生成 esds
          const payload = new Uint8Array(chunk.byteLength - adts.headerLen)
          const all = new Uint8Array(chunk.byteLength)
          chunk.copyTo(all)
          payload.set(all.subarray(adts.headerLen))
          mode = 'adts'
          muxer.addAudioChunk(
            new EncodedAudioChunk({
              type: chunk.type,
              timestamp: chunk.timestamp,
              duration: chunk.duration ?? 0,
              data: payload
            }),
            {
              decoderConfig: {
                codec: 'mp4a.40.2',
                sampleRate,
                numberOfChannels: adts.channels || channels,
                description: ascFromIndices(adts.objectType, adts.freqIndex, adts.channels || channels)
              }
            }
          )
          return
        }
        if (!description) mode = 'synthesized'
      }
      if (chunkCount === 1) {
        // 关键：Safari 给的 description 可能是一整段 ES_Descriptor，
        // 必须剥到 2 字节的 DecoderSpecificInfo，否则 esds 嵌套 → 播放器读不出音轨。
        const raw = description ? toBytes(description) : null
        const normalized = raw ? normalizeAacDescription(raw) : null
        if (normalized) {
          if (raw && normalized !== raw) mode = 'normalized'
          muxer.addAudioChunk(chunk, {
            decoderConfig: {
              codec: 'mp4a.40.2',
              sampleRate,
              numberOfChannels: channels,
              description: normalized
            }
          })
          return
        }
        mode = 'synthesized'
        muxer.addAudioChunk(chunk, {
          decoderConfig: {
            codec: 'mp4a.40.2',
            sampleRate,
            numberOfChannels: channels,
            description: fallbackDescription
          }
        })
        return
      }
      muxer.addAudioChunk(chunk, meta)
      } catch (e) {
        failure = e instanceof Error ? e : new Error(String(e))
      }
    },
    error: (e) => {
      failure = e instanceof Error ? e : new Error(String(e))
    }
  })
  encoder.configure({
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 128_000
  })

  const frames = buffer.length
  const chunkFrames = 1024
  for (let offset = 0; offset < frames; offset += chunkFrames) {
    if (failure) throw failure
    throwIfAborted(signal)
    const count = Math.min(chunkFrames, frames - offset)
    let data: AudioData
    try {
      // 首选 planar；Safari 只认 interleaved 时退回 'f32'
      const planar = new Float32Array(count * channels)
      for (let ch = 0; ch < channels; ch++) {
        planar.set(buffer.getChannelData(ch).subarray(offset, offset + count), ch * count)
      }
      data = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sampleRate) * 1e6),
        data: planar
      })
    } catch {
      const interleaved = new Float32Array(count * channels)
      for (let ch = 0; ch < channels; ch++) {
        const src = buffer.getChannelData(ch)
        for (let i = 0; i < count; i++) interleaved[i * channels + ch] = src[offset + i]!
      }
      data = new AudioData({
        format: 'f32',
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sampleRate) * 1e6),
        data: interleaved
      })
    }
    encoder.encode(data)
    data.close()
    onProgress(Math.min(1, (offset + count) / frames))
    if (encoder.encodeQueueSize > 24) {
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  await encoder.flush()
  if (failure) throw failure
  encoder.close()
  if (!chunkCount) throw new Error('音频编码失败')
  return { chunks: chunkCount, sampleRate, channels, mode }
}

/**
 * 导出单句卡拉 OK 视频：返回 MP4 blob（调用方负责下载/上传）。
 */
/**
 * 逐帧的渲染状态。`posterFirstFrame` 为真时第 0 帧返回**不带 karaoke** 的静态海报状态，
 * 让 Live 图的静止图与视频首帧完全一致（长按展开不会出现「照片满色 → 首帧未唱」的跳变）；
 * 其余帧把 `karaoke.time` 推到当前时刻，由 `drawKaraokeBlock` 决定点亮进度。
 */
export function karaokeFrameState(
  state: RenderState,
  timeSeconds: number,
  index: number,
  posterFirstFrame?: boolean
): RenderState {
  if (index === 0 && posterFirstFrame) return { ...state, karaoke: undefined }
  return {
    ...state,
    karaoke: {
      time: timeSeconds * 1000,
      highlightColor: state.karaoke?.highlightColor ?? '',
      timings: state.karaoke?.timings ?? []
    }
  }
}

export async function exportKaraokeVideo(opts: KaraokeVideoOptions): Promise<KaraokeVideoResult> {
  const { state, config, startTime, endTime, audioUrl, fps, posterFirstFrame, onProgress, signal } = opts
  if (!canExportVideoClientSide()) {
    throw new Error(
      videoExportUnavailableReason() === 'insecure' ? '视频合成需要通过 HTTPS 访问' : '当前浏览器不支持视频编码'
    )
  }
  if (!(endTime > startTime)) throw new Error('歌词时间段无效')

  const size = measurePoster(state, config)
  const { width, height } = videoFrameSize(size)
  const duration = endTime - startTime
  const frameCount = Math.max(2, Math.ceil(duration * fps))
  const scale = width / size.width

  onProgress?.(0, '加载音频')
  const fullAudio = await loadAudioBuffer(audioUrl, signal)
  throwIfAborted(signal)
  const audio = sliceAudio(fullAudio, startTime, Math.min(endTime, fullAudio.duration))

  const codec = await pickAvcCodec(width, height, fps)
  if (!codec) throw new Error('当前浏览器不支持 H.264 编码')

  // Safari 只有部分版本支持 AAC 编码；不支持就明确报错，别默默导出无声视频
  const audioSupport = await AudioEncoder.isConfigSupported({
    codec: 'mp4a.40.2',
    sampleRate: audio.sampleRate,
    numberOfChannels: audio.numberOfChannels,
    bitrate: 128_000
  }).catch(() => null)
  if (!audioSupport?.supported) throw new Error('当前浏览器不支持 AAC 音频编码')

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    audio: { codec: 'aac', numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate },
    fastStart: 'in-memory',
    // Chrome 的 AAC 编码器会带 priming 偏移（第一块时间戳 ≈0.17s），
    // strict 模式会直接抛错并让音轨变空壳，这里让 muxer 自己把每条轨对齐到 0。
    firstTimestampBehavior: 'offset'
  })

  // 1) 音频
  onProgress?.(0.02, '编码音频')
  const audioInfo = await encodeAudio(audio, muxer, (p) => onProgress?.(0.02 + p * 0.13, '编码音频'), signal)

  // 2) 视频
  onProgress?.(0.15, '渲染画面')
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布上下文')

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      throw e
    }
  })
  videoEncoder.configure({
    codec,
    width,
    height,
    bitrate: 6_000_000,
    framerate: fps,
    latencyMode: 'quality'
  })

  const frameDurationUs = Math.round(1e6 / fps)
  const keyFrameEvery = Math.max(1, Math.round(fps * 2))

  for (let i = 0; i < frameCount; i++) {
    throwIfAborted(signal)
    const t = startTime + i / fps
    const frameState = karaokeFrameState(state, t, i, posterFirstFrame)

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    drawFrame(ctx, frameState, config)
    ctx.setTransform(1, 0, 0, 1, 0, 0)

    const frame = new VideoFrame(canvas, {
      timestamp: i * frameDurationUs,
      duration: frameDurationUs
    })
    videoEncoder.encode(frame, { keyFrame: i % keyFrameEvery === 0 })
    frame.close()

    if (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 0))
    }
    if (i % 6 === 0) {
      onProgress?.(0.15 + (i / frameCount) * 0.84, '渲染画面')
    }
  }

  await videoEncoder.flush()
  videoEncoder.close()
  throwIfAborted(signal)

  onProgress?.(0.99, '封装 MP4')
  muxer.finalize()
  const buffer = (muxer.target as ArrayBufferTarget).buffer
  const blob = new Blob([buffer], { type: 'video/mp4' })
  onProgress?.(1, '完成')

  return { blob, width, height, duration, frames: frameCount, audio: audioInfo }
}

/** 触发浏览器下载 */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
