/**
 * ファイル処理の一意ID
 */
export type FileId = string

/**
 * Fileを継承した型のベース（ジェネリクスで拡張可能）
 */
export interface ProcessableFile extends File {
  // 必要に応じて追加のプロパティを定義可能
  // metadata?: Record<string, unknown>
}

/**
 * 処理結果（Fileを継承した型）
 */
export interface ProcessedFile extends File {
  // 処理後のファイル情報
  originalId: FileId
  processedAt: Date
  // 必要に応じて追加
}

/**
 * ファイル処理状態
 */
export type FileProcessingStatus = 'idle' | 'processing' | 'completed' | 'error'

/**
 * ファイル処理状態データ
 */
export interface FileProcessingState<TResult extends File = ProcessedFile> {
  id: FileId
  fileName: string
  status: FileProcessingStatus
  result?: TResult
  thumbnail?: string // サムネイル画像のBlob URL
  error?: string
  progress?: number // 0-100（オプション）
}

/**
 * ファイル処理コンテキストの型
 */
export interface FileProcessingContextValue<
  TInput extends ProcessableFile = ProcessableFile,
  TResult extends File = ProcessedFile
> {
  // ファイルを登録して処理開始（IDを返す）
  processFiles: (files: TInput[]) => Promise<FileId[]>
  
  // IDで状態を取得
  getFileState: (id: FileId) => FileProcessingState<TResult> | undefined
  
  // 全状態を取得
  getAllStates: () => Map<FileId, FileProcessingState<TResult>>
  
  // 状態をクリア
  clear: () => void
  
  // Worker対応チェック
  isWorkerSupported: boolean
}

