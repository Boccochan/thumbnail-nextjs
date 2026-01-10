import * as Comlink from 'comlink'
import type { FileId } from '@/types/file-processing'

/**
 * Worker → メインスレッドへのメッセージ
 */
export interface WorkerMessage {
  type: 'file-started' | 'file-completed' | 'file-error'
  fileId: FileId
  fileName: string
  result?: File // 処理結果のFileオブジェクト
  error?: string
}

/**
 * Worker API
 */
export interface FileProcessingWorkerApi {
  /**
   * ファイルを処理（ID付き）
   * @param fileId ファイルID
   * @param file 処理するファイル
   */
  processFile(fileId: FileId, file: File): Promise<void>
}

/**
 * 単一ファイルを処理（ロジックは簡略化）
 * TODO: 実際の処理ロジックを実装
 */
async function processFileInternal(fileId: FileId, file: File): Promise<File> {
  // TODO: 実際の処理ロジックを実装
  // 例: 画像リサイズ、フォーマット変換など
  
  const arrayBuffer = await file.arrayBuffer()
  
  // 処理をシミュレート（ファイルサイズに応じた処理時間）
  const processingTime = Math.min(arrayBuffer.byteLength / 1024 / 1024 * 200, 2000)
  await new Promise(resolve => setTimeout(resolve, processingTime))
  
  // 処理結果をFileオブジェクトとして返す
  // 実際の実装では、処理後のデータから新しいFileオブジェクトを作成
  const processedBlob = new Blob([arrayBuffer], { type: file.type })
  const processedFile = new File(
    [processedBlob],
    `processed_${file.name}`,
    { type: file.type, lastModified: Date.now() }
  )
  
  return processedFile
}

/**
 * Worker API実装
 */
async function processFile(fileId: FileId, file: File): Promise<void> {
  try {
    // 処理開始を通知
    self.postMessage({
      type: 'file-started',
      fileId,
      fileName: file.name,
    } as WorkerMessage)
    
    // ファイル処理
    const processedFile = await processFileInternal(fileId, file)
    
    // 結果をメインスレッドに通知
    self.postMessage({
      type: 'file-completed',
      fileId,
      fileName: file.name,
      result: processedFile,
    } as WorkerMessage)
  } catch (error) {
    // エラーを通知
    self.postMessage({
      type: 'file-error',
      fileId,
      fileName: file.name,
      error: error instanceof Error ? error.message : String(error),
    } as WorkerMessage)
  }
}

// Comlinkで公開
Comlink.expose({
  processFile,
})

