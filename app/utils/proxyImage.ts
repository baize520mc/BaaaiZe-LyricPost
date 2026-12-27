/**
 * 把外部图片 URL 包成本地图片代理，规避封面源（QQ/网易云 CDN）无 CORS 头
 * 导致 <img crossOrigin="anonymous"> 加载失败、canvas 被污染（toBlob 抛 SecurityError）。
 * 相对路径 / blob / data URI 直接返回原值。
 */
export function proxyImageUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) return url
  return `/api/proxy/image?url=${encodeURIComponent(url)}`
}
