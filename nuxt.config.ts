import { fileURLToPath } from 'url'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf-8')
) as { version: string }

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-01-30',
  runtimeConfig: {
    appVersion: pkg.version
  },
  future: {
    compatibilityVersion: 4
  },
  srcDir: 'app',
  serverDir: fileURLToPath(new URL('./server', import.meta.url)),
  dir: {
    public: fileURLToPath(new URL('./public', import.meta.url))
  },
  // 关闭 Nuxt DevTools 悬浮球：它会浮在编辑器底栏上，遮住播放条与按钮，影响 UI 审查
  devtools: { enabled: false },
  devServer: {
    host: '0.0.0.0',
    port: 3000
  },
  modules: ['@unocss/nuxt'],

  // 编辑器保存时会在源码目录留下临时目录，chokidar 监听到会 EBUSY 崩溃
  ignore: ['**/*.tmp', '**/.*.tmpdir', '**/.*.tmpdir/**', '**/.*.tmp'],

  // UnoCSS 配置
  unocss: {
    presets: [
      () => import('@unocss/preset-wind3').then(m => m.presetWind3())
    ],
    theme: {
      colors: {
        primary: 'var(--primary)',
        'primary-hover': 'var(--primary-hover)',
        'primary-light': 'var(--primary-light)',
        'primary-border': 'var(--primary-border)',
        'bg-primary': 'var(--bg-primary)',
        'bg-secondary': 'var(--bg-secondary)',
        'bg-tertiary': 'var(--bg-tertiary)',
        'bg-quaternary': 'var(--bg-quaternary)',
        'bg-hover': 'var(--bg-hover)',
        'text-primary': 'var(--text-primary)',
        'text-secondary': 'var(--text-secondary)',
        'text-tertiary': 'var(--text-tertiary)',
        'text-quaternary': 'var(--text-quaternary)',
        'text-disabled': 'var(--text-disabled)',
        'border-primary': 'var(--border-primary)',
        'border-secondary': 'var(--border-secondary)',
        'border-tertiary': 'var(--border-tertiary)',
        'border-quaternary': 'var(--border-quaternary)',
        'bg-primary-40': 'var(--bg-primary-40)',
        'bg-primary-10': 'var(--bg-primary-10)',
        'bg-primary-5': 'var(--bg-primary-5)',
        'bg-secondary-10': 'var(--bg-secondary-10)',
        'bg-secondary-20': 'var(--bg-secondary-20)',
        'bg-secondary-30': 'var(--bg-secondary-30)',
        'bg-secondary-40': 'var(--bg-secondary-40)',
        'bg-secondary-50': 'var(--bg-secondary-50)',
        'bg-secondary-60': 'var(--bg-secondary-60)',
        'bg-secondary-70': 'var(--bg-secondary-70)',
        'bg-secondary-80': 'var(--bg-secondary-80)',
        'bg-secondary-90': 'var(--bg-secondary-90)',
        'accent': 'var(--color-accent)',
        'accent-light': 'var(--color-accent-light)',
        'accent-hover': 'var(--color-accent-hover)',
        'error': 'var(--color-error)',
        'success': 'var(--color-success)',
        'warning': 'var(--color-warning)',
        'overlay-20': 'var(--overlay-20)',
        'overlay-40': 'var(--overlay-40)',
        'overlay-60': 'var(--overlay-60)',
        'overlay-80': 'var(--overlay-80)',
        'panel-bg': 'var(--panel-bg)',
        'panel-bg-alt': 'var(--panel-bg-alt)',
        'panel-bg-hover': 'var(--panel-bg-hover)'
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        '2xl': 'var(--radius-2xl)'
      },
      spacing: {
        xs: 'var(--spacing-xs)',
        sm: 'var(--spacing-sm)',
        md: 'var(--spacing-md)',
        lg: 'var(--spacing-lg)',
        xl: 'var(--spacing-xl)',
        '2xl': 'var(--spacing-2xl)',
        '3xl': 'var(--spacing-3xl)'
      }
    }
  },

  // 引入全局 CSS
  css: [
    '~/assets/css/tokens.css',
    '~/assets/css/main.css',
    '~/assets/css/fonts.css',
    '~/assets/css/dashboard.css'
  ],

  // TypeScript 配置
  typescript: {
    strict: true
  },

  // 服务器端配置
  nitro: {
    preset: 'node-server',
    experimental: {
      wasm: true,
      asyncContext: true
    },
    esbuild: {
      options: {
        target: 'esnext'
      }
    },
    externals: {
      inline: ['@applemusic-like-lyrics/lyric']
    },
    routeRules: {
      '/': { ssr: false },
      '/dashboard': { ssr: false },
      '/api/**': {
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0'
        }
      },
      '/_nuxt/**': {
        headers: {
          'Cache-Control': 'public, max-age=31536000, immutable'
        }
      }
    }
  },

  // Vite 配置
  vite: {
    // 仅允许本地访问开发服务器，避免 Vite 以 403 Blocked request 拒绝
    server: {
      allowedHosts: ['localhost', '127.0.0.1']
    },
    optimizeDeps: {
      exclude: [
        '@applemusic-like-lyrics/vue',
        '@applemusic-like-lyrics/lyric',
        'nuxt'
      ]
    },
    build: {
      target: 'esnext',
      cssMinify: 'esbuild'
    },
    ssr: {
      noExternal: ['@applemusic-like-lyrics/lyric']
    }
  },

  app: {
    head: {
      title: 'BaaaiZe LyricPost',
      meta: [
        { charset: 'utf-8' },
        { name: 'referrer', content: 'no-referrer' },
        {
          name: 'viewport',
          content:
            'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover'
        },
        { name: 'description', content: '歌词海报生成器' },
        { name: 'theme-color', content: '#111111' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'format-detection', content: 'telephone=no' }
      ]
    }
  },

  features: {
    inlineStyles: false
  }
})
