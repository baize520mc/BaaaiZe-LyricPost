/**
 * 本地插件夹具服务：给后台「添加插件」的联调提供固定地址。
 * 用法：node tests/serve-fixtures.mjs   （默认 127.0.0.1:4319）
 * 配合 LYRICPOST_PLUGIN_ALLOW_PRIVATE=1 使用，否则 SSRF 防护会拒绝回环地址。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const port = Number(process.env.FIXTURE_PORT || 4319)
const types = { '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' }

createServer(async (request, response) => {
  const path = normalize(decodeURIComponent((request.url || '/').split('?')[0])).replace(/^(\.\.[/\\])+/, '')
  if (path === '/ok.json') {
    response.writeHead(200, { 'content-type': types['.json'] })
    response.end(JSON.stringify({ url: 'http://127.0.0.1:4319/audio.mp3' }))
    return
  }
  try {
    const body = await readFile(join(root, path))
    response.writeHead(200, { 'content-type': types[extname(path)] || 'text/plain; charset=utf-8' })
    response.end(body)
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('not found')
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`fixtures on http://127.0.0.1:${port}`)
})
