import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { render } from '@testing-library/react'
import { FileProcessingProvider, useFileProcessingContext } from '@/contexts/FileProcessingContext'
import { createMockProcessableFile } from '../utils/file-helpers'
import React from 'react'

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
      // モックのpostMessageを呼び出し
      mockWorker.postMessage({
        type: 'file-started',
        fileId,
        fileName: file.name,
      })

      // 完了をシミュレート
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

describe('FileProcessingContext', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Workerのイベントリスナーをリセット
    messageListeners.length = 0
    mockWorker.addEventListener.mockClear()
    mockWorker.removeEventListener.mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('Context Providerが正常に初期化される', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <FileProcessingProvider>{children}</FileProcessingProvider>
    )

    const { result } = renderHook(() => useFileProcessingContext(), { wrapper })

    expect(result.current).toBeDefined()
    expect(result.current.isWorkerSupported).toBe(true)
    expect(typeof result.current.processFiles).toBe('function')
    expect(typeof result.current.getFileState).toBe('function')
    expect(typeof result.current.getAllStates).toBe('function')
    expect(typeof result.current.clear).toBe('function')
  })

  it('ファイル処理が開始できる', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <FileProcessingProvider>{children}</FileProcessingProvider>
    )

    const { result } = renderHook(() => useFileProcessingContext(), { wrapper })

    const file = createMockProcessableFile('test.txt', 'content')
    let fileIds: string[] = []
    await act(async () => {
      fileIds = await result.current.processFiles([file])
    })

    expect(fileIds).toBeInstanceOf(Array)
    expect(fileIds.length).toBe(1)
  })

  it('ファイル状態を取得できる', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <FileProcessingProvider>{children}</FileProcessingProvider>
    )

    const { result } = renderHook(() => useFileProcessingContext(), { wrapper })

    const file = createMockProcessableFile('test.txt', 'content')
    let fileIds: string[] = []
    await act(async () => {
      fileIds = await result.current.processFiles([file])
    })

    await waitFor(() => {
      const state = result.current.getFileState(fileIds[0])
      expect(state).toBeDefined()
      expect(state?.fileName).toBe('test.txt')
    })
  })

  it('全状態を取得できる', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <FileProcessingProvider>{children}</FileProcessingProvider>
    )

    const { result } = renderHook(() => useFileProcessingContext(), { wrapper })

    const file1 = createMockProcessableFile('test1.txt', 'content1')
    const file2 = createMockProcessableFile('test2.txt', 'content2')
    
    await act(async () => {
      await result.current.processFiles([file1, file2])
    })

    await waitFor(() => {
      const states = result.current.getAllStates()
      expect(states.size).toBe(2)
    })
  })

  it('状態をクリアできる', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <FileProcessingProvider>{children}</FileProcessingProvider>
    )

    const { result } = renderHook(() => useFileProcessingContext(), { wrapper })

    const file = createMockProcessableFile('test.txt', 'content')
    await act(async () => {
      await result.current.processFiles([file])
    })

    await waitFor(() => {
      expect(result.current.getAllStates().size).toBeGreaterThan(0)
    })

    act(() => {
      result.current.clear()
    })

    await waitFor(() => {
      expect(result.current.getAllStates().size).toBe(0)
    })
  })
})

