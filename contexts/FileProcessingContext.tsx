'use client'

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import type {
  FileId,
  ProcessableFile,
  ProcessedFile,
  FileProcessingState,
  FileProcessingContextValue,
} from '@/types/file-processing'

/**
 * Worker → メインスレッドへのメッセージ
 */
interface WorkerMessage {
  type: 'file-started' | 'file-completed' | 'file-error'
  fileId: FileId
  fileName: string
  result?: {
    name: string
    type: string
    lastModified: number
    size: number
    data: ArrayBuffer
  }
  error?: string
}

// Context作成
const FileProcessingContext = createContext<FileProcessingContextValue | null>(null)

/**
 * IDを生成するユーティリティ
 */
export function generateFileId(index: number): FileId {
  return `file-${Date.now()}-${index}-${Math.random().toString(36).substr(2, 9)}`
}

/**
 * FileProcessingProvider
 * 使い手はこれでラップするだけ
 */
export function FileProcessingProvider({ children }: { children: React.ReactNode }) {
  const [states, setStates] = useState<Map<FileId, FileProcessingState>>(new Map())
  const [isWorkerSupported, setIsWorkerSupported] = useState(true)
  
  const workerInstanceRef = useRef<Worker | null>(null)

  // Worker初期化
  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    // Web Worker対応チェック
    if (typeof Worker === 'undefined') {
      setIsWorkerSupported(false)
      return
    }

    try {
      // Workerインスタンスを作成
      // Next.jsでは、publicディレクトリのファイルを直接参照できる
      const workerInstance = new Worker('/file-processing.worker.js', { type: 'classic' })
      workerInstanceRef.current = workerInstance

      // postMessageイベントリスナー
      const handleMessage = (event: MessageEvent<WorkerMessage>) => {
        const message = event.data

        switch (message.type) {
          case 'file-started': {
            setStates((prev) => {
              const updated = new Map(prev)
              updated.set(message.fileId, {
                id: message.fileId,
                fileName: message.fileName,
                status: 'processing',
              })
              return updated
            })
            break
          }

          case 'file-completed': {
            if (message.result) {
              // ArrayBufferからFileオブジェクトを再構築
              const fileData = message.result
              const blob = new Blob([fileData.data], { type: fileData.type })
              const processedFile = new File(
                [blob],
                fileData.name,
                { type: fileData.type, lastModified: fileData.lastModified }
              ) as ProcessedFile
              
              setStates((prev) => {
                const updated = new Map(prev)
                const existing = updated.get(message.fileId)
                if (existing) {
                  updated.set(message.fileId, {
                    ...existing,
                    status: 'completed',
                    result: processedFile,
                  })
                }
                return updated
              })
            }
            break
          }

          case 'file-error': {
            setStates((prev) => {
              const updated = new Map(prev)
              const existing = updated.get(message.fileId)
              if (existing) {
                updated.set(message.fileId, {
                  ...existing,
                  status: 'error',
                  error: message.error,
                })
              }
              return updated
            })
            break
          }
        }
      }

      workerInstance.addEventListener('message', handleMessage)

      // エラーハンドリング
      workerInstance.onerror = (error) => {
        console.error('Worker error:', error)
        setIsWorkerSupported(false)
      }

      // クリーンアップ
      return () => {
        workerInstance.removeEventListener('message', handleMessage)
        workerInstance.terminate()
        workerInstanceRef.current = null
      }
    } catch (error) {
      console.error('Failed to initialize worker:', error)
      setIsWorkerSupported(false)
    }
  }, [])

  /**
   * ファイルを登録して処理開始（IDの配列を返す）
   */
  const processFiles = useCallback(
    async (files: ProcessableFile[]): Promise<FileId[]> => {
      if (!isWorkerSupported) {
        throw new Error('Web Worker is not supported on this device')
      }

      if (!workerInstanceRef.current || files.length === 0) {
        return []
      }

      // 各ファイルにIDを割り当て
      const fileIds: FileId[] = files.map((_, index) => generateFileId(index))

      // 各ファイルを処理開始（並列実行、完了したものから順に通知される）
      const filePromises = files.map(async (file, index) => {
        const fileId = fileIds[index]

        // 初期状態を設定
        setStates((prev) => {
          const updated = new Map(prev)
          updated.set(fileId, {
            id: fileId,
            fileName: file.name,
            status: 'processing',
          })
          return updated
        })

        // Workerで処理開始（postMessageを使用）
        try {
          workerInstanceRef.current!.postMessage({
            type: 'processFile',
            fileId,
            file,
          })
        } catch (error) {
          // エラーはWorker側で通知されるので、ここではログのみ
          console.error(`Failed to process file ${fileId}:`, error)
        }
      })

      // 全ファイルの処理開始を待つ（完了は待たない）
      await Promise.all(filePromises)

      return fileIds
    },
    [isWorkerSupported]
  )

  /**
   * IDで状態を取得
   */
  const getFileState = useCallback((id: FileId): FileProcessingState | undefined => {
    return states.get(id)
  }, [states])

  /**
   * 全状態を取得
   */
  const getAllStates = useCallback((): Map<FileId, FileProcessingState> => {
    return states
  }, [states])

  /**
   * 状態をクリア
   */
  const clear = useCallback(() => {
    setStates(new Map())
  }, [])

  const value: FileProcessingContextValue = {
    processFiles,
    getFileState,
    getAllStates,
    clear,
    isWorkerSupported,
  }

  return (
    <FileProcessingContext.Provider value={value}>
      {children}
    </FileProcessingContext.Provider>
  )
}

/**
 * Contextを使用するためのHook
 */
export function useFileProcessingContext(): FileProcessingContextValue {
  const context = useContext(FileProcessingContext)
  if (!context) {
    throw new Error('useFileProcessingContext must be used within FileProcessingProvider')
  }
  return context
}

