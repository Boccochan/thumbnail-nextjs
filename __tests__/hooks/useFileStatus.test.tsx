import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useFileStatus } from '@/hooks/useFileStatus'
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

describe('useFileStatus', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <FileProcessingProvider>{children}</FileProcessingProvider>
  )

  beforeEach(() => {
    vi.clearAllMocks()
    // Workerのイベントリスナーをリセット
    messageListeners.length = 0
  })

  it('fileIdがnullの場合、idle状態を返す', () => {
    const { result } = renderHook(() => useFileStatus(null), { wrapper })

    expect(result.current.status).toBe('idle')
    expect(result.current.isProcessing).toBe(false)
    expect(result.current.isCompleted).toBe(false)
    expect(result.current.hasError).toBe(false)
    expect(result.current.result).toBeNull()
    expect(result.current.error).toBeNull()
    expect(result.current.state).toBeNull()
  })

  it('fileIdがundefinedの場合、idle状態を返す', () => {
    const { result } = renderHook(() => useFileStatus(undefined), { wrapper })

    expect(result.current.status).toBe('idle')
    expect(result.current.isProcessing).toBe(false)
  })

  it('存在しないfileIdの場合、idle状態を返す', () => {
    const { result } = renderHook(() => useFileStatus('non-existent-id'), { wrapper })

    expect(result.current.status).toBe('idle')
    expect(result.current.state).toBeNull()
  })

  it('ファイル処理の状態が正しく返される', async () => {
    // 両方のフックを同じProviderインスタンスで使用するカスタムフック
    const useTestHooks = (fileId: string | null) => {
      const context = useFileProcessingContext()
      const status = useFileStatus(fileId)
      return { context, status }
    }

    const { result, rerender } = renderHook(
      ({ fileId }: { fileId: string | null }) => useTestHooks(fileId),
      {
        wrapper,
        initialProps: { fileId: null },
      }
    )

    // ファイルを処理
    const file = createMockProcessableFile('test.txt', 'content')
    let fileIds: string[] = []
    await act(async () => {
      fileIds = await result.current.context.processFiles([file])
    })

    // 状態が設定されるのを待つ
    await waitFor(() => {
      const state = result.current.context.getFileState(fileIds[0])
      expect(state).toBeDefined()
      expect(state?.status).toBe('processing')
    })

    // fileIdを設定してuseFileStatusを更新
    rerender({ fileId: fileIds[0] })

    // 状態が正しく返されることを確認
    await waitFor(() => {
      expect(result.current.status.status).toBe('processing')
      expect(result.current.status.isProcessing).toBe(true)
      expect(result.current.status.state?.fileName).toBe('test.txt')
    })
  })
})

