/**
 * サムネイル生成の統合ロジック
 */
import type { FileWithHash, FileWithThumbnail, ThumbnailResult } from '../types'
import type { ThumbnailWorkerApi } from '../types'
import * as Comlink from 'comlink'
import { isPdfFile, isImageFile, ERROR_MESSAGES, normalizeErrorMessage } from '../common'
import { hasCrashedFile, trackProcessingStart, trackProcessingSuccess } from '../crashTracker'
import { generateThumbnailFromImage } from './image'
import { generateThumbnailFromPdf } from './pdf'

/**
 * 単一ファイルのサムネイルを生成
 */
const generateSingleThumbnail = async (
  file: FileWithHash,
  worker: Comlink.Remote<ThumbnailWorkerApi>
): Promise<ThumbnailResult> => {
  try {
    // ファイルタイプが空の場合はエラー
    if (!file.type || file.type.trim() === '') {
      throw new Error(ERROR_MESSAGES.UNSUPPORTED_FILE_TYPE)
    }
    
    // クラッシュ情報をチェック
    // クラッシュしたファイルをサムネイル化しても再び失敗する可能性があるためリトライしない
    if (hasCrashedFile(file.hash)) {
      return {
        success: false,
        file,
        error: ERROR_MESSAGES.THUMBNAIL_GENERATION_FAILED,
      }
    }

    // ここから「新たに処理を開始する」のでクラッシュ追跡を開始
    await trackProcessingStart(file.hash, file.name)
    
    let result: FileWithThumbnail

    if (isPdfFile(file.type)) {
      result = await generateThumbnailFromPdf(file, worker)
    } else if (isImageFile(file.type)) {
      result = await generateThumbnailFromImage(file, worker)
    } else {
      throw new Error(ERROR_MESSAGES.UNSUPPORTED_FILE_TYPE)
    }

    await trackProcessingSuccess(file.hash, file.name)

    return { success: true, file: result }
  } catch (error) {
    const errorMessage = normalizeErrorMessage(error, ERROR_MESSAGES.THUMBNAIL_GENERATION_FAILED)
    // エラー時はクラッシュ情報を保持（次回 hasCrashedFile でスキップ）
    // あえて保持することで次回実行時に無駄にサムネイル化しないようにする。
    // 苦肉の策ではある。低スペックなデバイスだと大きいファイルを画像化すると
    // メモリ飛ぶ可能性があるためその対策として二回目移行は表示しない戦略。
    // 一応ユーザーの意思でリセットできる関数は用意してある。
    return {
      success: false,
      file,
      error: errorMessage,
    }
  }
}

/**
 * 全ファイルのサムネイルを生成（順次実行）
 */
export const generateThumbnails = async (
  files: FileWithHash[],
  worker: Comlink.Remote<ThumbnailWorkerApi>
): Promise<ThumbnailResult[]> => {
  const results: ThumbnailResult[] = []
  
  // 順次実行している理由はWorkerを並列に実行させないため。
  // Workerを並列で実行できるかどうかはOSバージョンやコア数に影響する。
  // 並列にしないのは可能な限りアプリが動くようにするため。
  // 処理時間が長すぎるものは強制的にキャンセルしサムネイルは表示しない。
  // モバイルのカメラはデバイスの性能に比例するはずため、カメラの画像が高い
  // デバイスは比例して高いはず。その逆もしかり。よって、タイムアウトが発生
  // するのは基本外部から受け取ったファイルだが、使い方としてはそれほど
  // 頻度が高くないはず。
  for (const file of files) {
    const result = await generateSingleThumbnail(file, worker)
    results.push(result)
  }
  
  return results
}

