import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    // 兼容 Win7 版使用的 Electron 22（Node 16）
    build: { target: 'node16' }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { target: 'node16' }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [vue()],
    // 兼容 Win7 版使用的 Electron 22（Chromium 108）
    build: { target: 'chrome108' }
  }
})
