/**
 * サムネイル生成関連の型定義
 */

/**
 * hash付きFile型
 */
export type FileWithHash = File & { hash: string }

/**
 * サムネイル付きFile型
 */
export type FileWithThumbnail = File & { hash: string; thumbnail: File }

/**
 * サムネイル生成結果（成功またはエラー）
 */
export type ThumbnailResult = 
  | { success: true; file: FileWithThumbnail }
  | { success: false; file: FileWithHash; error: string }

/**
 * Worker API型定義
 */
export interface ThumbnailWorkerApi {
  /**
   * 画像ファイルを処理
   * @param file 処理するファイル
   * @returns 処理結果（ArrayBufferとメタデータ）
   */
  processImage(
    file: File
  ): Promise<{
    fileData: {
      name: string
      type: string
      lastModified: number
      size: number
      data: ArrayBuffer
    }
    thumbnail: ArrayBuffer
  }>
}

