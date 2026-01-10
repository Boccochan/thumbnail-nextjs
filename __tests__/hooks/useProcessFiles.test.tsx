import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useProcessFiles } from '@/hooks/useProcessFiles'
import { FileProcessingProvider } from '@/contexts/FileProcessingContext'
import { createMockProcessableFile } from '../utils/file-helpers'

// Worker APIのモック
vi.mock('@/workers/file-processing.worker', () => ({
  FileProcessingWorkerApi: {},
}))

// Workerのモック
const messageListeners: Array<(event: MessageEvent) => void> = []
const mockWorker = {
  postMessage: vi.fn((data: any) => {
    // postMessageが呼ばれたら、登録されているmessageイベントリスナーをトリガー
    const event = new MessageEvent('message', { data })
    messageListeners.forEach(listener => listener(event))
  }),
  addEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
    if (type === 'message') {
      messageListeners.push(listener)
    }
  }),
  removeEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
    if (type === 'message') {
      const index = messageListeners.indexOf(listener)
      if (index > -1) {
        messageListeners.splice(index, 1)
      }
    }
  }),
  terminate: vi.fn(),
  onerror: null,
}

// Workerコンストラクタのモック
global.Worker = class Worker {
  constructor(...args: any[]) {
    return mockWorker as any
  }
} as unknown as typeof Worker

// Comlinkのモック
vi.mock('comlink', () => ({
  wrap: vi.fn(() => ({
    processFile: vi.fn(async (fileId: string, file: File) => {
      mockWorker.postMessage({
        type: 'file-started',
        fileId,
        fileName: file.name,
      })

      setTimeout(() => {
        const processedFile = new File(['processed'], `processed_${file.name}`, { type: file.type })
        mockWorker.postMessage({
          type: 'file-completed',
          fileId,
          fileName: file.name,
          result: processedFile,
        })
      }, 10)
    }),
  })),
  expose: vi.fn(),
}))

describe('useProcessFiles', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <FileProcessingProvider>{children}</FileProcessingProvider>
  )

  beforeEach(() => {
    vi.clearAllMocks()
    // Workerのイベントリスナーをリセット
    messageListeners.length = 0
  })

  it('processFilesが正常に動作する', async () => {
    const { result } = renderHook(() => useProcessFiles(), { wrapper })

    const file = createMockProcessableFile('test.txt', 'content')
    const fileIds = await result.current.processFiles([file])

    expect(fileIds).toBeInstanceOf(Array)
    expect(fileIds.length).toBe(1)
    expect(typeof fileIds[0]).toBe('string')
  })

  it('複数ファイルを処理できる', async () => {
    const { result } = renderHook(() => useProcessFiles(), { wrapper })

    const file1 = createMockProcessableFile('test1.txt', 'content1')
    const file2 = createMockProcessableFile('test2.txt', 'content2')
    const file3 = createMockProcessableFile('test3.txt', 'content3')

    const fileIds = await result.current.processFiles([file1, file2, file3])

    expect(fileIds.length).toBe(3)
    expect(fileIds[0]).toBeDefined()
    expect(fileIds[1]).toBeDefined()
    expect(fileIds[2]).toBeDefined()
  })

  it('空の配列を処理してもエラーにならない', async () => {
    const { result } = renderHook(() => useProcessFiles(), { wrapper })

    const fileIds = await result.current.processFiles([])

    expect(fileIds).toEqual([])
  })

  it('isWorkerSupportedが正しく返される', () => {
    const { result } = renderHook(() => useProcessFiles(), { wrapper })

    expect(typeof result.current.isWorkerSupported).toBe('boolean')
  })
})

