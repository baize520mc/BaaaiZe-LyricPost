/**
 * 把 scripts/plugin-prelude/guest.js 打包成自包含 IIFE，gzip 后写入
 * server/utils/plugins/prelude.generated.ts。
 *
 * 生成物随仓库提交：运行时不依赖 esbuild，生产镜像也不需要原生二进制。
 * 修改 guest.js 后执行 `node scripts/build-plugin-prelude.mjs` 重新生成。
 */
import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const output = resolve(root, 'server/utils/plugins/prelude.generated.ts')

const result = await build({
  entryPoints: [resolve(root, 'scripts/plugin-prelude/guest.js')],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  inject: [resolve(root, 'scripts/plugin-prelude/shim.js')],
  logLevel: 'warning'
})

const code = result.outputFiles[0].text
const compressed = gzipSync(Buffer.from(code, 'utf8'), { level: 9 })

const file = `/**
 * 自动生成，禁止手改。
 * 由 scripts/build-plugin-prelude.mjs 从 scripts/plugin-prelude/guest.js 打包而来。
 * ${code.length} 字节源码，gzip 后 ${compressed.length} 字节。
 */
export const PLUGIN_PRELUDE_GZIP_BASE64 = '${compressed.toString('base64')}'
`

mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, file)
console.log(`prelude: ${code.length} bytes -> ${compressed.length} bytes (${(compressed.length / 1024).toFixed(1)} KB base64)`)
