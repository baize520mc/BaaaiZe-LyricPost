/**
 * 最小 LX 插件，用于验证沙箱链路（tests/serve-fixtures.mjs 提供本地服务）。
 * 结构与真实洛雪音乐源一致：从 globalThis.lx 取 API，初始化后上报音源。
 */
const { EVENT_NAMES, request, on, send } = globalThis.lx

const http = (url, options) => new Promise((resolve, reject) => {
  request(url, options, (error, response, body) => {
    if (error) reject(error)
    else resolve(body)
  })
})

on(EVENT_NAMES.request, ({ action }) => {
  if (action === 'musicUrl') {
    return http('http://127.0.0.1:4319/ok.json', { method: 'get' }).then((body) => body.url)
  }
  return Promise.reject(new Error(`不支持的操作：${action}`))
})

send(EVENT_NAMES.inited, {
  status: true,
  openDevTools: false,
  sources: {
    kw: { name: '酷我音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k'] },
    tx: { name: '腾讯音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k'] }
  }
})
