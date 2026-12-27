// esbuild inject 入口：把 bundle 内所有裸 Buffer 引用指向 buffer 包，
// 避免依赖模块在 globalThis.Buffer 赋值前就访问全局 Buffer。
export { Buffer } from 'buffer'
