/**
 * サムネイル処理の共通関数・定数・エラーハンドリング
 */
import * as Comlink from 'comlink'
import type { ThumbnailWorkerApi } from './types'

// ============================================================================
// 定数定義
// ============================================================================

/**
 * エラーメッセージ
 */
export const ERROR_MESSAGES = {
  THUMBNAIL_GENERATION_FAILED: 'サムネイルの生成に失敗',
  UNSUPPORTED_FILE_TYPE: 'サポートされていないファイル形式です',
  WORKER_NOT_SUPPORTED: 'このデバイスではWeb Workerがサポートされていません',
  CANVAS_CONTEXT_NOT_AVAILABLE: 'Canvas contextを取得できませんでした',
  FAILED_TO_CREATE_BLOB_FROM_PDF: 'PDFからBlobの作成に失敗しました',
  FAILED_TO_READ_FILE_CHUNK: 'ファイルチャンクの読み込みに失敗しました',
  FILE_READER_ERROR: 'FileReaderエラーが発生しました',
  PDF_SHOULD_BE_CONVERTED: 'PDFファイルはgenerateThumbnailを呼び出す前に画像に変換する必要があります',
  PREVIEW_NOT_AVAILABLE: 'プレビューを表示できません',
  ANOTHER_GENERATION_IN_PROGRESS: '別のサムネイル生成が既に進行中です',
  WORKER_NOT_READY: 'サムネイル生成の準備中です。少し待ってから再度お試しください',
} as const

/**
 * エラーメッセージ生成関数
 */
export const ERROR_MESSAGE_FACTORIES = {
  UNSUPPORTED_FILE_TYPE_WITH_TYPE: (fileType: string): string => `サポートされていないファイル形式です: ${fileType}`,
} as const

/**
 * ERROR_MESSAGE_FACTORIESで生成されるメッセージの検証関数
 * 新しいファクトリ関数を追加した場合、ここにも対応する検証関数を追加する
 */
const ERROR_MESSAGE_PATTERN_MATCHERS = [
  // UNSUPPORTED_FILE_TYPE_WITH_TYPE に対応
  (message: string): boolean => /^サポートされていないファイル形式です:/.test(message),
] as const

/**
 * ファイルタイプ
 */
export const FILE_TYPES = {
  PDF: 'application/pdf',
  PNG: 'image/png',
  JPEG: 'image/jpeg',
  JPG: 'image/jpg',
} as const

/**
 * サムネイル処理のタイムアウト（ミリ秒）
 * ユーザービリティの観点から最大3秒にした。デバイスのスペックに関係なく3秒以上は長いと思う。
 */
export const THUMBNAIL_TIMEOUT_MS = 3000

/**
 * ハッシュ表示用の文字数
 */
export const HASH_DISPLAY = {
  SHORT_PREFIX: 8,
  LONG_PREFIX: 16,
} as const

/**
 * 画像処理関連の定数
 */
export const IMAGE_PROCESSING = {
  MAX_THUMBNAIL_SIZE: 860,
  THUMBNAIL_WIDTH: 860,  // サムネイルの幅
  THUMBNAIL_HEIGHT: 1216, // サムネイルの高さ（A4比率 1:1.414）
  JPEG_QUALITY: 0.85,
  PDF_RENDER_SCALE: 0.7,
} as const

/**
 * MIMEタイプ
 */
export const MIME_TYPES = {
  JPEG: 'image/jpeg',
  JSON: 'application/json',
} as const

/**
 * Canvas設定
 */
export const CANVAS_CONFIG = {
  CONTEXT_2D: '2d',
} as const

/**
 * 数値定数
 */
export const NUMERIC_CONSTANTS = {
  FILE_HASH_CHUNK_SIZE: 2097152, // 2MB
  REQUEST_IDLE_CALLBACK_TIMEOUT: 100,
  SET_TIMEOUT_DELAY: 0,
  PDF_FIRST_PAGE: 1,
  PDF_VERBOSITY_NONE: 0,
} as const

/**
 * サポートされている画像タイプ
 */
export const SUPPORTED_IMAGE_TYPES = [
  FILE_TYPES.PNG,
  FILE_TYPES.JPEG,
  FILE_TYPES.JPG,
] as const

/**
 * ファイルタイプ判定ヘルパー
 */
export const isPdfFile = (fileType: string): boolean => {
  return fileType === FILE_TYPES.PDF
}

export const isImageFile = (fileType: string): boolean => {
  return SUPPORTED_IMAGE_TYPES.includes(fileType as typeof SUPPORTED_IMAGE_TYPES[number])
}

/**
 * ログ設定
 */
export const LOG_CONFIG = {
  ENABLE_VERBOSE: process.env.NODE_ENV === 'development',
} as const

// ============================================================================
// エラーハンドリング
// ============================================================================

/**
 * エラーオブジェクトから詳細情報を抽出
 */
export const extractErrorInfo = (error: unknown): {
  message: string
  stack?: string
  name: string
} => {
  if (error instanceof Error) {
    return {
      message: error.message,
      stack: error.stack,
      name: error.name,
    }
  }
  return {
    message: String(error),
    name: typeof error,
  }
}

/**
 * エラーメッセージを正規化
 * カスタムエラーメッセージ（ERROR_MESSAGESで定義されているもの）はそのまま使用し、
 * ネイティブAPIからの英語エラーはすべて「サムネイルの生成に失敗」に統一する
 */
export const normalizeErrorMessage = (error: unknown, defaultMessage: string): string => {
  if (error instanceof Error && error.message) {
    const message = error.message
    
    // ERROR_MESSAGESで定義されているカスタムエラーメッセージかチェック
    const customMessages = Object.values(ERROR_MESSAGES) as readonly string[]
    if (customMessages.includes(message)) {
      // カスタムエラーメッセージはそのまま返す
      return message
    }
    
    // ERROR_MESSAGE_FACTORIESで生成されるメッセージパターンをチェック
    // パターンマッチャーを使用して動的に検証
    if (ERROR_MESSAGE_PATTERN_MATCHERS.some(matcher => matcher(message))) {
      return message
    }
  }
  return defaultMessage
}

// ============================================================================
// 共通関数
// ============================================================================

/**
 * メインスレッドのブロックを最小化するために、処理を分割して実行
 */
export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(() => resolve(), { timeout: NUMERIC_CONSTANTS.REQUEST_IDLE_CALLBACK_TIMEOUT })
    } else {
      setTimeout(() => resolve(), NUMERIC_CONSTANTS.SET_TIMEOUT_DELAY)
    }
  })
}

/**
 * Promiseにタイムアウトを追加するヘルパー関数
 */
export const withTimeout = <T,>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage: string
): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined

  const clearTimeoutSafely = (): void => {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId)
      timeoutId = undefined
    }
  }

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      clearTimeoutSafely()
      reject(new Error(errorMessage))
    }, timeoutMs)
  })

  return Promise.race<[Promise<T>, Promise<never>]>([
    promise,
    timeoutPromise,
  ]).finally(() => {
    clearTimeoutSafely()
  })
}

/**
 * Worker結果からFileオブジェクトを再構築
 */
export const reconstructFileFromWorkerResult = (result: {
  fileData: {
    name: string
    type: string
    lastModified: number
    size: number
    data: ArrayBuffer
  }
  thumbnail: ArrayBuffer
}): File => {
  const fileBlob = new Blob([result.fileData.data], { type: result.fileData.type })
  return new File(
    [fileBlob],
    result.fileData.name,
    { type: result.fileData.type, lastModified: result.fileData.lastModified }
  )
}

/**
 * サムネイルArrayBufferからFileオブジェクトを生成
 */
export const createThumbnailFile = (thumbnail: ArrayBuffer): File => {
  const thumbnailBlob = new Blob([thumbnail], { type: MIME_TYPES.JPEG })
  return new File([thumbnailBlob], 'thumbnail.jpg', { type: MIME_TYPES.JPEG })
}

// ============================================================================
// クリーンアップ関数
// ============================================================================

/**
 * ComlinkプロキシとWorkerを安全にクリーンアップ
 */
export const cleanupComlinkWorker = (
  workerProxy: Comlink.Remote<ThumbnailWorkerApi> | null,
  workerInstance: Worker | null
): void => {
    // Comlinkプロキシを明示的に解放
    if (workerProxy) {
        // Comlink.releaseProxy はシンボルプロパティ
        const releaseProxy = workerProxy[Comlink.releaseProxy]
        if (typeof releaseProxy === 'function') {
            releaseProxy()
        }
    }
  
    // Workerを終了
    if (workerInstance) {
        workerInstance.terminate()
    }
}

/**
 * ObjectURLを安全に解放
 */
export const cleanupObjectURL = (url: string | null): void => {
  if (url) {
    URL.revokeObjectURL(url)
  }
}


