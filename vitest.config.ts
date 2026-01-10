import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    // このプロジェクトのテストのみを実行
    include: ['__tests__/**/*.{test,spec}.{js,ts,tsx}'],
    exclude: [
      'node_modules',
      '.next',
      'dist',
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
    },
    // プロジェクトのnode_modulesを優先的に解決
    preserveSymlinks: false,
    dedupe: ['react', 'react-dom'],
    // プロジェクトのnode_modulesを最初に検索する
    modules: [path.resolve(__dirname, 'node_modules'), 'node_modules'],
  },
})

