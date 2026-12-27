/**
 * 最小 MusicFree 插件，用于验证协议自动识别。
 * MusicFree 插件通过 module.exports 暴露 platform / search / getMediaSource。
 */
const platform = { name: '测试源', primaryKey: ['id'], supportedSearchType: ['music'] }

module.exports = {
  platform,
  search: async (query, page) => ({ isEnd: true, data: [] }),
  getMediaSource: async (item, quality) => ({ url: 'http://127.0.0.1:4319/ok.json' }),
  userVariables: [{ key: 'token', name: '令牌', hint: '随便填' }]
}
