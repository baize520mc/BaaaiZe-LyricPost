import { codeTaken } from './store'

/** 5 位码字符表：去掉 I / O，避免手输时和 1 / 0 混淆 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'

export function generateCode(length = 5): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = ''
    for (let i = 0; i < length; i++) {
      code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
    }
    if (!codeTaken(code)) return code
  }
  throw new Error('生成短码失败，请重试')
}

export function normalizeCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
}
