'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import * as Comlink from 'comlink'
import type { ThumbnailWorkerApi, FileWithHash, ThumbnailResult } from './types'
import { generateThumbnails } from './generators'
import { ERROR_MESSAGES, cleanupComlinkWorker } from './common'
import { cleanExpiredCrashedFiles } from './crashTracker'

export interface UseThumbnailReturn {
  createThumbnails: (files: FileWithHash[]) => Promise<ThumbnailResult[]>
  isProcessing: boolean
  isWorkerSupported: boolean
  isReady: boolean
}

/**
 * Workerを初期化するフック
 */
const useInitializeThumbnailWorker = () => {
  const [isWorkerSupported, setIsWorkerSupported] = useState(true)
  const [isReady, setIsReady] = useState(false)
  const workerRef = useRef<Comlink.Remote<ThumbnailWorkerApi> | null>(null)
  const workerInstanceRef = useRef<Worker | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    // Workerサポートチェック
    if (typeof Worker === 'undefined') {
      setIsWorkerSupported(false)
      setIsReady(false)
      return
    }

    try {
      const workerInstance = new Worker(
        new URL('./worker.ts', import.meta.url),
        { type: 'module' }
      )
      workerInstanceRef.current = workerInstance

      const workerProxy = Comlink.wrap<ThumbnailWorkerApi>(workerInstance)
      workerRef.current = workerProxy

      workerInstance.onerror = (event: ErrorEvent) => {
        // ブラウザは最新を想定。それ以外はそもそもサポート外。
        // ベストエフォートで努力はするができない場合は諦める。
        setIsWorkerSupported(false)
        setIsReady(false)
      }

      setIsReady(true)
    } catch (error) {
      setIsWorkerSupported(false)
      setIsReady(false)
    }

    return () => {
      // クリーンアップ関数を使用
      cleanupComlinkWorker(workerRef.current, workerInstanceRef.current)
      
      // 参照をクリア
      workerInstanceRef.current = null
      workerRef.current = null
      setIsReady(false)
    }
  }, [])

  return { workerRef, isWorkerSupported, isReady }
}

/**
 * サムネイル生成を行うカスタムフック
 */
export const useThumbnail = (): UseThumbnailReturn => {
  const [isProcessing, setIsProcessing] = useState(false)
  const { workerRef, isWorkerSupported, isReady } = useInitializeThumbnailWorker()
  const isProcessingRef = useRef(false)

  // アプリ起動時に期限切れクラッシュ情報をクリーンアップ
  useEffect(() => {
    if (typeof window !== 'undefined') {
      cleanExpiredCrashedFiles()
    }
  }, [])

  // 並列実行を防ぐガード関数（useCallback でメモ化）
  const withGuard = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      // Worker サポート状況を先にチェック
      if (!isWorkerSupported) {
        throw new Error(ERROR_MESSAGES.WORKER_NOT_SUPPORTED)
      }

      // サポートはされているがまだ準備中
      if (!isReady) {
        throw new Error(ERROR_MESSAGES.WORKER_NOT_READY)
      }

      // 既に処理中の場合は拒否
      if (isProcessingRef.current) {
        throw new Error(ERROR_MESSAGES.ANOTHER_GENERATION_IN_PROGRESS)
      }

      // 処理中フラグを設定
      isProcessingRef.current = true
      setIsProcessing(true)

      try {
        return await fn()
      } finally {
        isProcessingRef.current = false
        setIsProcessing(false)
      }
    },
    [isWorkerSupported, isReady]
  )

  const createThumbnails = useCallback(
    async (files: FileWithHash[]): Promise<ThumbnailResult[]> => {
      return withGuard(async () => {
        if (!workerRef.current) {
          // ここに来るのは異常系なので NOT_SUPPORTED を維持
          throw new Error(ERROR_MESSAGES.WORKER_NOT_SUPPORTED)
        }

        if (files.length === 0) {
          return []
        }

        return await generateThumbnails(files, workerRef.current)
      })
    },
    [withGuard, workerRef]
  )

  return {
    createThumbnails,
    isProcessing,
    isWorkerSupported,
    isReady,
  }
}

