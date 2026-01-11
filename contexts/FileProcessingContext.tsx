'use client'

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import * as Comlink from 'comlink'
import type { FileProcessingWorkerApi } from '@/workers/file-processing.worker'
import type { FileId, ProcessableFile } from '@/types/file-processing'
import { pdfToImage, sendLog } from '@/utils/thumbnail'
import { getCrashedFiles, addCrashedFile, removeCrashedFile, hasCrashedFile } from '@/utils/crash-storage'
import { generateFileHash } from '@/utils/file-hash'

// Context作成
const FileProcessingContext = createContext<FileProcessingContextValue | null>(null)

/**
 * IDを生成するユーティリティ（一意性を保証）
 */
let idCounter = 0
export const generateFileId = (index: number): FileId => {
  return `file-${Date.now()}-${index}-${++idCounter}` as FileId
}

/**
 * ファイル処理結果
 */
export interface FileResult {
  fileId: FileId
  file: File
  fileName: string
  thumbnail?: string
  error?: string
}

/**
 * ファイル処理コンテキストの型
 */
export interface FileProcessingContextValue {
  processFiles: (files: ProcessableFile[]) => Promise<FileResult[]>
  getFileResults: () => FileResult[]
  removeFile: (fileId: FileId) => void
  clear: () => void
  isWorkerSupported: boolean
  isProcessing: boolean
}

// ============================================================================
// Worker初期化のカスタムフック
// ============================================================================

/**
 * Worker初期化のカスタムフック
 */
const useFileProcessingWorker = () => {
  const [isWorkerSupported, setIsWorkerSupported] = useState(true)
  const workerRef = useRef<Comlink.Remote<FileProcessingWorkerApi> | null>(null)
  const workerInstanceRef = useRef<Worker | null>(null)
  const workerResultsRef = useRef<Map<FileId, { fileData: any; thumbnail: ArrayBuffer }>>(new Map())

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    if (typeof Worker === 'undefined') {
      setIsWorkerSupported(false)
      return
    }

    try {
      const workerInstance = new Worker(
        new URL('../workers/file-processing.worker.ts', import.meta.url),
        { type: 'module' }
      )
      workerInstanceRef.current = workerInstance

      const workerProxy = Comlink.wrap<FileProcessingWorkerApi>(workerInstance)
      workerRef.current = workerProxy

      // postMessageハンドラを追加（Comlinkの返り値がシリアライズできないため）
      const handleMessage = (event: MessageEvent<any>) => {
        const message = event.data
        if (message.type === 'file-completed' && message.result && message.thumbnail) {
          workerResultsRef.current.set(message.fileId, {
            fileData: message.result,
            thumbnail: message.thumbnail,
          })
        }
      }

      workerInstance.addEventListener('message', handleMessage)

      workerInstance.onerror = async (error) => {
        await sendLog('error', 'Worker error', {
          error: error.message || String(error),
        })
        setIsWorkerSupported(false)
      }

      return () => {
        workerInstance.removeEventListener('message', handleMessage)
        workerInstance.terminate()
        workerInstanceRef.current = null
        workerRef.current = null
        workerResultsRef.current.clear()
      }
    } catch (error) {
      sendLog('error', 'Failed to initialize worker', {
        message: error instanceof Error ? error.message : String(error),
      }).catch(() => {
        // sendLogのエラーは無視
      })
      setIsWorkerSupported(false)
    }
  }, [])

  return { workerRef, isWorkerSupported, workerResultsRef }
}

// ============================================================================
// ファイル処理関連のヘルパー関数（コンポーネント外に定義）
// ============================================================================

const THUMBNAIL_TIMEOUT_MS = 3000 // 3秒

/**
 * Promiseにタイムアウトを追加するヘルパー関数
 */
const withTimeout = <T,>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage: string
): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => {
        reject(new Error(errorMessage))
      }, timeoutMs)
    }),
  ])
}

/**
 * 30日以上経過したクラッシュ情報を削除
 */
const cleanupExpiredCrashedFiles = (): void => {
  getCrashedFiles()
}

/**
 * ファイルのMD5ハッシュを生成（IDを事前に割り当て）
 */
const generateFileHashesForFiles = async (
  files: ProcessableFile[],
  fileIds: FileId[]
): Promise<Map<FileId, string>> => {
  const fileHashMap = new Map<FileId, string>()
  
  await Promise.all(
    files.map(async (file, index) => {
      const fileId = fileIds[index]
      try {
        const hash = await generateFileHash(file)
        fileHashMap.set(fileId, hash)
      } catch (error) {
        await sendLog('error', `Failed to generate hash for ${file.name}`, {
          error: error instanceof Error ? error.message : String(error),
        })
        fileHashMap.set(fileId, '')
      }
    })
  )
  
  return fileHashMap
}

/**
 * クラッシュ情報があるファイルをフィルタ
 */
const filterCrashedFileIds = async (fileHashMap: Map<FileId, string>): Promise<Set<FileId>> => {
  const crashedFiles = new Set<FileId>()
  const allCrashedFiles = getCrashedFiles()
  
  for (const [fileId, hash] of fileHashMap.entries()) {
    if (hash) {
      const isCrashed = hasCrashedFile(hash)
      const matchingCrashedInfo = allCrashedFiles.find((f) => f.hash === hash)
      await sendLog('log', `[filterCrashedFileIds] チェック: ID=${fileId}, ハッシュ=${hash.substring(0, 8)}..., クラッシュ済み=${isCrashed}`, {
        fileId,
        hashPrefix: hash.substring(0, 8),
        isCrashed,
        matchingFileName: matchingCrashedInfo?.fileName,
      })
      if (isCrashed) {
        crashedFiles.add(fileId)
      }
    }
  }
  return crashedFiles
}

/**
 * クラッシュしたファイルの結果を作成
 */
const createCrashedFileResults = (
  files: ProcessableFile[],
  fileIds: FileId[],
  crashedFiles: Set<FileId>
): FileResult[] => {
  const results: FileResult[] = []
  files.forEach((file, index) => {
    const fileId = fileIds[index]
    if (crashedFiles.has(fileId)) {
      results.push({
        fileId,
        file,
        fileName: file.name,
        error: 'サムネイルの生成ができませんでした',
      })
    }
  })
  return results
}

/**
 * 処理対象ファイルのリストを作成
 */
const createFilesToProcess = (
  files: ProcessableFile[],
  fileIds: FileId[],
  fileHashMap: Map<FileId, string>,
  crashedFiles: Set<FileId>
): Array<{ file: ProcessableFile; fileId: FileId; hash: string }> => {
  const results: Array<{ file: ProcessableFile; fileId: FileId; hash: string }> = []
  files.forEach((file, index) => {
    const fileId = fileIds[index]
    const hash = fileHashMap.get(fileId) || ''
    if (!crashedFiles.has(fileId)) {
      results.push({ file, fileId, hash })
    }
  })
  return results
}

/**
 * PDFファイルを画像に変換してからWorkerでサムネイル化まで実行
 */
const processPdfFileToThumbnail = async (
  file: ProcessableFile,
  fileId: FileId,
  hash: string,
  worker: Comlink.Remote<FileProcessingWorkerApi>,
  workerResultsRef: React.MutableRefObject<Map<FileId, { fileData: any; thumbnail: ArrayBuffer }>>
): Promise<FileResult> => {
  if (hash) {
    const crashedInfo = {
      timestamp: Date.now(),
      hash,
      fileName: file.name,
    }
    await sendLog('log', `[processPdfFileToThumbnail] クラッシュ情報を追加: ${file.name}`, {
      hash: hash.substring(0, 16) + '...',
      timestamp: crashedInfo.timestamp,
    })
    addCrashedFile(crashedInfo)
    // 追加後のlocalStorageを確認
    const afterAdd = getCrashedFiles()
    await sendLog('log', `[processPdfFileToThumbnail] 追加後のlocalStorage: ${afterAdd.length}件`, {
      count: afterAdd.length,
      files: afterAdd.map(f => ({ hash: f.hash.substring(0, 8) + '...', fileName: f.fileName })),
    })
  }

  try {
    const imageUrl = await pdfToImage(file)
    const response = await fetch(imageUrl)
    const blob = await response.blob()
    const imageFile = new File([blob], `${file.name}.jpg`, {
      type: 'image/jpeg',
      lastModified: file.lastModified,
    })
    URL.revokeObjectURL(imageUrl)

    await sendLog('log', `[processPdfFileToThumbnail] Worker処理開始: ${file.name}`, {
      imageFileSize: imageFile.size,
      imageFileType: imageFile.type,
    })
    
    const startTime = Date.now()
    
    // Worker処理にタイムアウトを追加（返り値は使わず、postMessageで受け取る）
    await withTimeout(
      worker.processFile(fileId, imageFile),
      THUMBNAIL_TIMEOUT_MS,
      'サムネイルの生成ができませんでした'
    )
    
    // postMessageで送信されたデータを取得（少し待機してから取得）
    await new Promise((resolve) => setTimeout(resolve, 50))
    const result = workerResultsRef.current.get(fileId)
    
    if (!result) {
      throw new Error('Worker result not found')
    }
    
    const elapsedTime = Date.now() - startTime
    await sendLog('log', `[processPdfFileToThumbnail] Worker処理完了: ${file.name} (${elapsedTime}ms)`, {
      hasThumbnail: !!result.thumbnail,
      thumbnailSize: result.thumbnail?.byteLength,
    })
    
    // 結果を削除（メモリリーク防止）
    workerResultsRef.current.delete(fileId)
    
    if (hash) {
      await sendLog('log', `[processPdfFileToThumbnail] クラッシュ情報を削除（成功）: ${file.name}`, {
        hash: hash.substring(0, 16) + '...',
      })
      removeCrashedFile(hash)
      // 削除後のlocalStorageを確認
      const afterRemove = getCrashedFiles()
      await sendLog('log', `[processPdfFileToThumbnail] 削除後のlocalStorage: ${afterRemove.length}件`, {
        count: afterRemove.length,
      })
    }
    
    // Fileオブジェクトを再構築
    const fileBlob = new Blob([result.fileData.data], { type: result.fileData.type })
    const processedFile = new File(
      [fileBlob],
      result.fileData.name,
      { type: result.fileData.type, lastModified: result.fileData.lastModified }
    )
    
    let thumbnailUrl: string | undefined
    if (result.thumbnail) {
      const thumbnailBlob = new Blob([result.thumbnail], { type: 'image/jpeg' })
      thumbnailUrl = URL.createObjectURL(thumbnailBlob)
    }

    return {
      fileId,
      file: processedFile,
      fileName: file.name,
      thumbnail: thumbnailUrl,
    }
  } catch (error) {
    if (hash) {
      await sendLog('log', `[processPdfFileToThumbnail] エラー発生 - クラッシュ情報は削除しない（次回スキップ用）: ${file.name}`, {
        hash: hash.substring(0, 16) + '...',
      })
      // エラー時は削除しない（次回スキップするため）
      const current = getCrashedFiles()
      await sendLog('log', `[processPdfFileToThumbnail] エラー後のlocalStorage（保持）: ${current.length}件`, {
        count: current.length,
      })
    }

    await sendLog('error', `[processPdfFileToThumbnail] エラー発生: ${file.name}`, {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      name: error instanceof Error ? error.name : typeof error,
    })

    let errorMessage = 'サムネイルの生成ができませんでした'
    if (error instanceof Error) {
      const message = error.message
      if (message.includes('Rendering cancelled') || message.includes('cancel')) {
        errorMessage = 'サムネイルの生成ができませんでした（タイムアウト）'
      } else if (message.includes('サムネイルの生成ができませんでした')) {
        errorMessage = message
      }
    }

    return {
      fileId,
      file,
      fileName: file.name,
      error: errorMessage,
    }
  }
}

/**
 * 画像ファイルをWorkerでサムネイル化
 */
const processImageFileToThumbnail = async (
  fileId: FileId,
  file: File,
  hash: string,
  worker: Comlink.Remote<FileProcessingWorkerApi>,
  workerResultsRef: React.MutableRefObject<Map<FileId, { fileData: any; thumbnail: ArrayBuffer }>>
): Promise<FileResult> => {
  // 画像ファイルもlocalStorageに追加（PDFと同様）
  if (hash) {
    const crashedInfo = {
      timestamp: Date.now(),
      hash,
      fileName: file.name,
    }
    await sendLog('log', `[processImageFileToThumbnail] クラッシュ情報を追加: ${file.name}`, {
      hash: hash.substring(0, 16) + '...',
      timestamp: crashedInfo.timestamp,
    })
    addCrashedFile(crashedInfo)
    // 追加後のlocalStorageを確認
    const afterAdd = getCrashedFiles()
    await sendLog('log', `[processImageFileToThumbnail] 追加後のlocalStorage: ${afterAdd.length}件`, {
      count: afterAdd.length,
      files: afterAdd.map(f => ({ hash: f.hash.substring(0, 8) + '...', fileName: f.fileName })),
    })
  }

  try {
    await sendLog('log', `[processImageFileToThumbnail] Worker処理開始: ${file.name}`, {
      fileSize: file.size,
      fileType: file.type,
    })
    
    const startTime = Date.now()
    
    // Worker処理にタイムアウトを追加（返り値は使わず、postMessageで受け取る）
    await withTimeout(
      worker.processFile(fileId, file),
      THUMBNAIL_TIMEOUT_MS,
      'サムネイルの生成ができませんでした'
    )
    
    // postMessageで送信されたデータを取得（少し待機してから取得）
    await new Promise((resolve) => setTimeout(resolve, 50))
    const result = workerResultsRef.current.get(fileId)
    
    if (!result) {
      throw new Error('Worker result not found')
    }
    
    const elapsedTime = Date.now() - startTime
    await sendLog('log', `[processImageFileToThumbnail] Worker処理完了: ${file.name} (${elapsedTime}ms)`, {
      hasThumbnail: !!result.thumbnail,
      thumbnailSize: result.thumbnail?.byteLength,
    })
    
    // 結果を削除（メモリリーク防止）
    workerResultsRef.current.delete(fileId)
    
    if (hash) {
      await sendLog('log', `[processImageFileToThumbnail] クラッシュ情報を削除（成功）: ${file.name}`, {
        hash: hash.substring(0, 16) + '...',
      })
      removeCrashedFile(hash)
      // 削除後のlocalStorageを確認
      const afterRemove = getCrashedFiles()
      await sendLog('log', `[processImageFileToThumbnail] 削除後のlocalStorage: ${afterRemove.length}件`, {
        count: afterRemove.length,
      })
    }
    
    // Fileオブジェクトを再構築
    const fileBlob = new Blob([result.fileData.data], { type: result.fileData.type })
    const processedFile = new File(
      [fileBlob],
      result.fileData.name,
      { type: result.fileData.type, lastModified: result.fileData.lastModified }
    )
    
    let thumbnailUrl: string | undefined
    if (result.thumbnail) {
      const thumbnailBlob = new Blob([result.thumbnail], { type: 'image/jpeg' })
      thumbnailUrl = URL.createObjectURL(thumbnailBlob)
    }

    return {
      fileId,
      file: processedFile,
      fileName: file.name,
      thumbnail: thumbnailUrl,
    }
  } catch (error) {
    if (hash) {
      await sendLog('log', `[processImageFileToThumbnail] エラー発生 - クラッシュ情報は削除しない（次回スキップ用）: ${file.name}`, {
        hash: hash.substring(0, 16) + '...',
      })
      // エラー時は削除しない（次回スキップするため）
      const current = getCrashedFiles()
      await sendLog('log', `[processImageFileToThumbnail] エラー後のlocalStorage（保持）: ${current.length}件`, {
        count: current.length,
      })
    }

    await sendLog('error', `[processImageFileToThumbnail] エラー発生: ${file.name}`, {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      name: error instanceof Error ? error.name : typeof error,
    })
    
    let errorMessage = 'サムネイルの生成ができませんでした'
    if (error instanceof Error && error.message === 'サムネイルの生成ができませんでした') {
      errorMessage = 'サムネイルの生成ができませんでした'
    }
    
    return {
      fileId,
      file,
      fileName: file.name,
      error: errorMessage,
    }
  }
}

/**
 * ファイルを処理（PDF/画像の分岐）
 */
const processSingleFile = async (
  file: ProcessableFile,
  fileId: FileId,
  hash: string,
  worker: Comlink.Remote<FileProcessingWorkerApi>,
  workerResultsRef: React.MutableRefObject<Map<FileId, { fileData: any; thumbnail: ArrayBuffer }>>
): Promise<FileResult> => {
  if (file.type === 'application/pdf') {
    return processPdfFileToThumbnail(file, fileId, hash, worker, workerResultsRef)
  } else if (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/jpg') {
    return processImageFileToThumbnail(fileId, file, hash, worker, workerResultsRef)
  }
  
  return {
    fileId,
    file,
    fileName: file.name,
    error: 'サポートされていないファイル形式です',
  }
}

/**
 * 全ファイルを処理（順次実行で安全に処理）
 */
const processAllFiles = async (
  filesToProcess: Array<{ file: ProcessableFile; fileId: FileId; hash: string }>,
  worker: Comlink.Remote<FileProcessingWorkerApi>,
  workerResultsRef: React.MutableRefObject<Map<FileId, { fileData: any; thumbnail: ArrayBuffer }>>
): Promise<FileResult[]> => {
  const results: FileResult[] = []
  
  // 順次実行（メモリ使用量とリソース競合を回避）
  for (const { file, fileId, hash } of filesToProcess) {
    try {
      const result = await processSingleFile(file, fileId, hash, worker, workerResultsRef)
      results.push(result)
    } catch (error) {
      // 個別のエラーをキャッチしてFileResultとして返す
      await sendLog('error', `Error processing file ${fileId}`, {
        message: error instanceof Error ? error.message : String(error),
      })
      results.push({
        fileId,
        file,
        fileName: file.name,
        error: error instanceof Error ? error.message : 'サムネイルの生成ができませんでした',
      })
    }
  }
  
  return results
}

// ============================================================================
// コンポーネント
// ============================================================================

/**
 * FileProcessingProvider
 */
export const FileProcessingProvider = ({ children }: { children: React.ReactNode }) => {
  const [fileResults, setFileResults] = useState<FileResult[]>([])
  const [isProcessing, setIsProcessing] = useState(false)
  
  // Worker初期化（カスタムフック）
  const { workerRef, isWorkerSupported, workerResultsRef } = useFileProcessingWorker()

  /**
   * ファイルを登録して処理開始（結果配列を返す）
   */
  const processFiles = useCallback(
    async (files: ProcessableFile[]): Promise<FileResult[]> => {
      if (!isWorkerSupported || !workerRef.current || files.length === 0) {
        if (!isWorkerSupported) {
          throw new Error('Web Worker is not supported on this device')
        }
        return []
      }

      setIsProcessing(true)

      try {
        // 1. 30日以上経過したクラッシュ情報を削除
        cleanupExpiredCrashedFiles()

        // localStorageの値を表示
        const crashedFilesInStorage = getCrashedFiles()
        await sendLog('log', '[processFiles] ====== スピナー開始時のlocalStorage ======', {
          count: crashedFilesInStorage.length,
          files: crashedFilesInStorage.map((info, index) => ({
            index,
            hash: info.hash.substring(0, 16) + '...',
            fileName: info.fileName,
            timestamp: new Date(info.timestamp).toISOString(),
          })),
        })

        // 2. 各ファイルにIDを割り当て（最初に一度だけ生成）
        const fileIds: FileId[] = files.map((_, index) => generateFileId(index))

        // 3. ファイルのMD5ハッシュを生成（事前に割り当てたIDを使用）
        const fileHashMap = await generateFileHashesForFiles(files, fileIds)
        
        // ハッシュ値を表示
        const hashMapArray: Array<{ fileId: string; hash: string; fileName: string }> = []
        fileHashMap.forEach((hash, fileId) => {
          const file = files[fileIds.indexOf(fileId)]
          hashMapArray.push({
            fileId,
            hash,
            fileName: file?.name || '',
          })
        })
        await sendLog('log', '[processFiles] ====== 生成されたハッシュ値 ======', {
          hashes: hashMapArray.map(({ fileId, hash, fileName }) => ({
            fileName,
            fileId,
            hash: hash.substring(0, 16) + '...',
            fullHash: hash,
          })),
        })

        // 4. クラッシュ情報があるファイルをフィルタ
        const crashedFiles = await filterCrashedFileIds(fileHashMap)
        
        await sendLog('log', '[processFiles] ====== クラッシュファイルのフィルタ結果 ======', {
          crashedCount: crashedFiles.size,
          crashedFileIds: Array.from(crashedFiles),
          crashedFiles: Array.from(crashedFiles).map((fileId) => {
            const hash = fileHashMap.get(fileId)
            const file = files[fileIds.indexOf(fileId)]
            return {
              fileId,
              fileName: file?.name || '',
              hash: hash?.substring(0, 16) + '...' || '',
              fullHash: hash || '',
            }
          }),
        })

        // 5. クラッシュしたファイルの結果を作成
        const crashedResults = createCrashedFileResults(files, fileIds, crashedFiles)

        // 6. 処理対象ファイルのリストを作成
        const filesToProcess = createFilesToProcess(files, fileIds, fileHashMap, crashedFiles)

        // 7. 全ファイルを処理
        const processedResults = await processAllFiles(filesToProcess, workerRef.current, workerResultsRef)

        // 8. 結果を結合して保存
        const allResults = [...crashedResults, ...processedResults]
        setFileResults((prev) => [...prev, ...allResults])

        return allResults
      } catch (error) {
        await sendLog('error', 'Unexpected error in processFiles', {
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        })
        throw error
      } finally {
        setIsProcessing(false)
      }
    },
    [isWorkerSupported, workerRef, workerResultsRef]
  )

  /**
   * 処理結果の配列を取得
   */
  const getFileResults = useCallback((): FileResult[] => {
    return fileResults
  }, [fileResults])

  /**
   * ファイルを削除
   */
  const removeFile = useCallback((fileId: FileId) => {
    setFileResults((prev) => {
      const updated = prev.filter((result) => {
        if (result.fileId === fileId) {
          if (result.thumbnail) {
            URL.revokeObjectURL(result.thumbnail)
          }
          return false
        }
        return true
      })
      return updated
    })
  }, [])

  /**
   * 状態をクリア
   */
  const clear = useCallback(() => {
    fileResults.forEach((result) => {
      if (result.thumbnail) {
        URL.revokeObjectURL(result.thumbnail)
      }
    })
    setFileResults([])
  }, [fileResults])

  const value: FileProcessingContextValue = {
    processFiles,
    getFileResults,
    removeFile,
    clear,
    isWorkerSupported,
    isProcessing,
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
export const useFileProcessingContext = (): FileProcessingContextValue => {
  const context = useContext(FileProcessingContext)
  if (!context) {
    throw new Error('useFileProcessingContext must be used within FileProcessingProvider')
  }
  return context
}
