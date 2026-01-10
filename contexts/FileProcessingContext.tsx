'use client'

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import * as Comlink from 'comlink'
import type { FileProcessingWorkerApi } from '@/workers/file-processing.worker'
import type {
  FileId,
  ProcessableFile,
  ProcessedFile,
  FileProcessingState,
  FileProcessingContextValue,
} from '@/types/file-processing'
import type { WorkerMessage } from '@/workers/file-processing.worker'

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
  
  const workerRef = useRef<Comlink.Remote<FileProcessingWorkerApi> | null>(null)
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

    // postMessageイベントリスナー（Comlink経由でもpostMessageが送られる）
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
            
            // サムネイルのArrayBufferからBlob URLを生成
            let thumbnailUrl: string | undefined
            if (message.thumbnail) {
              const thumbnailBlob = new Blob([message.thumbnail], { type: 'image/jpeg' })
              thumbnailUrl = URL.createObjectURL(thumbnailBlob)
            }
            
            setStates((prev) => {
              const updated = new Map(prev)
              const existing = updated.get(message.fileId)
              if (existing) {
                // 既存のサムネイルURLがあれば解放
                if (existing.thumbnail) {
                  URL.revokeObjectURL(existing.thumbnail)
                }
                
                updated.set(message.fileId, {
                  ...existing,
                  status: 'completed',
                  result: processedFile,
                  thumbnail: thumbnailUrl,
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

    try {
      // Next.js 14では、import.meta.urlを使った方法でWorkerファイルを読み込む
      // 記事のパターンに従って、@/エイリアスを使用
      // 参考: https://park.is/blog_posts/20250417_nextjs_comlink_examples/
      // contexts/FileProcessingContext.tsx から workers/file-processing.worker.ts への相対パス
      const workerInstance = new Worker(
        new URL('../workers/file-processing.worker.ts', import.meta.url),
        { type: 'module' }
      )
      workerInstanceRef.current = workerInstance

      // ComlinkでWorkerをラップ
      const workerProxy = Comlink.wrap<FileProcessingWorkerApi>(workerInstance)
      workerRef.current = workerProxy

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
        workerRef.current = null
        
        // 全てのサムネイルURLを解放
        setStates((prev) => {
          prev.forEach((state) => {
            if (state.thumbnail) {
              URL.revokeObjectURL(state.thumbnail)
            }
          })
          return new Map()
        })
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

      if (!workerRef.current || files.length === 0) {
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

        // Workerで処理開始（Comlinkを使用）
        try {
          const result = await workerRef.current!.processFile(fileId, file)
          
          // 結果を処理（postMessageで通知済みだが、確実に状態を更新）
          if (result) {
            // ArrayBufferからFileオブジェクトを再構築（postMessageでも受け取るが、念のため）
            const fileArrayBuffer = await result.file.arrayBuffer()
            const fileData = {
              name: result.file.name,
              type: result.file.type,
              lastModified: result.file.lastModified,
              size: result.file.size,
              data: fileArrayBuffer,
            }
            
            // サムネイルのArrayBufferからBlob URLを生成
            let thumbnailUrl: string | undefined
            if (result.thumbnail) {
              const thumbnailBlob = new Blob([result.thumbnail], { type: 'image/jpeg' })
              thumbnailUrl = URL.createObjectURL(thumbnailBlob)
            }
            
            setStates((prev) => {
              const updated = new Map(prev)
              const existing = updated.get(fileId)
              if (existing) {
                // 既存のサムネイルURLがあれば解放
                if (existing.thumbnail) {
                  URL.revokeObjectURL(existing.thumbnail)
                }
                
                updated.set(fileId, {
                  ...existing,
                  status: 'completed',
                  result: result.file as ProcessedFile,
                  thumbnail: thumbnailUrl,
                })
              }
              return updated
            })
          }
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
    // 全てのサムネイルURLを解放してからクリア
    states.forEach((state) => {
      if (state.thumbnail) {
        URL.revokeObjectURL(state.thumbnail)
      }
    })
    setStates(new Map())
  }, [states])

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

