import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const XMP_JPEG_HEADER = 'http://ns.adobe.com/xap/1.0/\0'

/** 在 JPEG 的 SOI 之后插入一段 APP1(XMP)，返回新的 JPEG 字节 */
export function injectXmp(jpeg: Buffer, xml: string): Buffer {
  if (jpeg.length < 2 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    throw new Error('封面图不是合法 JPEG')
  }
  const payload = Buffer.concat([Buffer.from(XMP_JPEG_HEADER, 'latin1'), Buffer.from(xml, 'utf8')])
  if (payload.length + 2 > 0xffff) throw new Error('XMP 段过大')
  const header = Buffer.alloc(4)
  header[0] = 0xff
  header[1] = 0xe1
  header.writeUInt16BE(payload.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, jpeg.subarray(2)])
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => {
    switch (char) {
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '&':
        return '&amp;'
      case '"':
        return '&quot;'
      default:
        return '&apos;'
    }
  })
}

/** 安卓：Google Motion Photo（JPEG 里写 XMP，EOI 之后直接拼 MP4） */
export function packMotionPhoto(jpeg: Buffer, mp4: Buffer): Buffer {
  // Primary 的 Item:Length 必须等于「JPEG 部分的字节数」，而 XMP 本身写在 JPEG 里，
  // 长度数字一变 JPEG 长度就变 —— 迭代到稳定（一般两轮）。
  let primaryLength = jpeg.length
  let packed = Buffer.alloc(0)
  for (let attempt = 0; attempt < 4; attempt++) {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="BaaaiZe LyricPost">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:GCamera="http://ns.google.com/photos/1.0/camera/"
    xmlns:Container="http://ns.google.com/photos/1.0/container/"
    xmlns:Item="http://ns.google.com/photos/1.0/container/item/"
    GCamera:MotionPhoto="1"
    GCamera:MotionPhotoVersion="1"
    GCamera:MotionPhotoPresentationTimestampUs="0">
   <Container:Directory>
    <rdf:Seq>
     <rdf:li rdf:parseType="Resource">
      <Container:Item Item:Mime="image/jpeg" Item:Semantic="Primary" Item:Length="${primaryLength}" Item:Padding="0"/>
     </rdf:li>
     <rdf:li rdf:parseType="Resource">
      <Container:Item Item:Mime="video/mp4" Item:Semantic="Motion" Item:Length="${mp4.length}" Item:Padding="0"/>
     </rdf:li>
    </rdf:Seq>
   </Container:Directory>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>`
    const still = injectXmp(jpeg, xml)
    const stable = still.length === primaryLength
    primaryLength = still.length
    packed = Buffer.concat([still, mp4])
    if (stable) break
  }
  return packed
}

/** iOS：静止图写 XMP 的 Apple:ContentIdentifier，MOV 写同名 UUID */
export function packIosStill(jpeg: Buffer, identifier: string): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="BaaaiZe LyricPost">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:apple="http://ns.apple.com/1.0/"
    apple:ContentIdentifier="${escapeXml(identifier)}"/>
 </rdf:RDF>
</x:xmpmeta>`
  return injectXmp(jpeg, xml)
}

function ffmpegBinary(): string {
  return process.env.FFMPEG_PATH || 'ffmpeg'
}

/**
 * iOS 的 MOV：把客户端的 MP4 无损转成 QuickTime 容器，并写入
 * com.apple.quicktime.content.identifier（与静止图同一个 UUID）。
 */
export async function packIosMovie(input: string, output: string, identifier: string): Promise<void> {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    input,
    '-c',
    'copy',
    '-movflags',
    '+faststart+use_metadata_tags',
    '-metadata',
    `com.apple.quicktime.content.identifier=${identifier}`,
    '-f',
    'mov',
    output
  ]
  await execFileAsync(ffmpegBinary(), args, { timeout: 120_000 })
}

/** 极简 store-only ZIP（给 .pvt 兜底包用，不压缩、无额外依赖） */
export function createZip(files: { name: string; data: Buffer }[]): Buffer {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8')
    const crc = crc32(file.data)
    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(file.data.length, 18)
    local.writeUInt32LE(file.data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    nameBuf.copy(local, 30)
    chunks.push(local, file.data)

    const dir = Buffer.alloc(46 + nameBuf.length)
    dir.writeUInt32LE(0x02014b50, 0)
    dir.writeUInt16LE(20, 4)
    dir.writeUInt16LE(20, 6)
    dir.writeUInt16LE(0, 8)
    dir.writeUInt16LE(0, 10)
    dir.writeUInt16LE(0, 12)
    dir.writeUInt16LE(0, 14)
    dir.writeUInt32LE(crc, 16)
    dir.writeUInt32LE(file.data.length, 20)
    dir.writeUInt32LE(file.data.length, 24)
    dir.writeUInt16LE(nameBuf.length, 28)
    dir.writeUInt16LE(0, 30)
    dir.writeUInt16LE(0, 32)
    dir.writeUInt16LE(0, 34)
    dir.writeUInt16LE(0, 36)
    dir.writeUInt32LE(0, 38)
    dir.writeUInt32LE(offset, 42)
    nameBuf.copy(dir, 46)
    central.push(dir)

    offset += local.length + file.data.length
  }

  const centralStart = offset
  const centralBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(centralStart, 16)
  end.writeUInt16LE(0, 20)

  return Buffer.concat([...chunks, centralBuf, end])
}

let crcTable: Uint32Array | null = null

function crc32(data: Buffer): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
      let value = i
      for (let bit = 0; bit < 8; bit++) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
      }
      crcTable[i] = value >>> 0
    }
  }
  let crc = 0xffffffff
  for (const byte of data) {
    crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}
