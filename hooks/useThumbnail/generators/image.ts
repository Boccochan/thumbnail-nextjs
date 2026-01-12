/**
 * 画像ファイルのサムネイル生成
 */
import type { FileWithHash, FileWithThumbnail } from '../types'
import type { ThumbnailWorkerApi } from '../types'
import * as Comlink from 'comlink'
import { 
  ERROR_MESSAGES,
  THUMBNAIL_TIMEOUT_MS,
  normalizeErrorMessage,
  withTimeout,
  reconstructFileFromWorkerResult,
  createThumbnailFile,
} from '../common'

/**
 * 画像からサムネイルを生成（Worker呼び出し）
 */
export const generateThumbnailFromImage = async (
  file: FileWithHash,
  worker: Comlink.Remote<ThumbnailWorkerApi>
): Promise<FileWithThumbnail> => {
  try {
    // Worker処理実行（タイムアウト付き）
    const result = await withTimeout(
      worker.processImage(file),
      THUMBNAIL_TIMEOUT_MS,
      ERROR_MESSAGES.THUMBNAIL_GENERATION_FAILED
    )

    // Fileオブジェクトを再構築
    const processedFile = reconstructFileFromWorkerResult(result)
    
    // サムネイルFileを生成
    const thumbnailFile = createThumbnailFile(result.thumbnail)

    return {
      ...processedFile,
      hash: file.hash,
      thumbnail: thumbnailFile,
    }
  } catch (error) {
    const errorMessage = normalizeErrorMessage(error, ERROR_MESSAGES.THUMBNAIL_GENERATION_FAILED)
    throw new Error(errorMessage)
  }
}

