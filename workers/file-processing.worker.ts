import * as Comlink from 'comlink'
import type { FileId } from '@/types/file-processing'

const MAX_THUMBNAIL_SIZE = 384
const JPEG_QUALITY = 0.85

/**
 * Worker → メインスレッドへのメッセージ
 */
export interface WorkerMessage {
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
  thumbnail?: ArrayBuffer // サムネイル画像のArrayBuffer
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
   * @returns 処理結果（Fileオブジェクトは含めず、ArrayBufferとメタデータのみ）
   */
  processFile(
    fileId: FileId,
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

/**
 * 画像をリサイズしてJPGに圧縮
 */
const resizeImage = async (imageData: ArrayBuffer | Blob, maxSize: number = MAX_THUMBNAIL_SIZE): Promise<ArrayBuffer> => {
  // ImageBitmapを作成
  let imageBitmap: ImageBitmap
  if (imageData instanceof ArrayBuffer) {
    const blob = new Blob([imageData])
    imageBitmap = await createImageBitmap(blob)
  } else {
    imageBitmap = await createImageBitmap(imageData)
  }

  try {
    // リサイズサイズを計算
    let width = imageBitmap.width
    let height = imageBitmap.height

    if (width > height) {
      if (width > maxSize) {
        height = Math.round((height * maxSize) / width)
        width = maxSize
      }
    } else {
      if (height > maxSize) {
        width = Math.round((width * maxSize) / height)
        height = maxSize
      }
    }

    // OffscreenCanvasでリサイズ
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')
    
    if (!ctx) {
      throw new Error('Canvas context not available')
    }

    ctx.drawImage(imageBitmap, 0, 0, width, height)

    // JPEGに圧縮してBlobを生成
    const blob = await canvas.convertToBlob({
      type: 'image/jpeg',
      quality: JPEG_QUALITY
    })
    
    // BlobをArrayBufferに変換して返す
    return await blob.arrayBuffer()
  } finally {
    // ImageBitmapを解放
    imageBitmap.close()
  }
}


/**
 * 画像ファイルのサムネイルを生成（バックグラウンドで圧縮処理）
 * PDFファイルは受け取らない（メインスレッドでimage化済み）
 */
const generateThumbnail = async (file: File): Promise<ArrayBuffer> => {
  if (file.type === 'application/pdf') {
    throw new Error('PDF files should be converted to image before calling generateThumbnail')
  }
  
  if (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/jpg') {
    // 画像の場合: リサイズして圧縮
    console.log(`[Worker] generateThumbnail開始: ${file.name}`, {
      fileType: file.type,
      fileSize: file.size,
    })
    const arrayBuffer = await file.arrayBuffer()
    const thumbnail = await resizeImage(arrayBuffer, MAX_THUMBNAIL_SIZE)
    console.log(`[Worker] generateThumbnail完了: ${file.name}`, {
      thumbnailSize: thumbnail.byteLength,
    })
    return thumbnail
  } else {
    throw new Error('Unsupported file type: ' + file.type)
  }
}

/**
 * 単一ファイルを処理（サムネイル生成を含む）
 */
const processFileInternal = async (
  fileId: FileId,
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
}> => {
  // サムネイルを生成（バックグラウンドで圧縮処理）
  const thumbnailBuffer = await generateThumbnail(file)
  
  // 元のファイルデータも保持（ArrayBufferとして）
  const arrayBuffer = await file.arrayBuffer()
  
  // ファイルデータをメタデータ付きで返す（Fileオブジェクトは含めない）
  const fileData = {
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    size: file.size,
    data: arrayBuffer,
  }
  
  return {
    fileData,
    thumbnail: thumbnailBuffer,
  }
}

/**
 * Worker API実装（Comlink経由で呼ばれる）
 */
const processFile = async (
  fileId: FileId,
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
}> => {
  console.log(`[Worker] processFile開始: ${file.name}`, {
    fileId,
    fileType: file.type,
    fileSize: file.size,
  })
  
  // 処理開始を通知
  self.postMessage({
    type: 'file-started',
    fileId,
    fileName: file.name,
  } as WorkerMessage)
  
  try {
    // ファイル処理（サムネイル生成を含む）
    console.log(`[Worker] processFileInternal開始: ${file.name}`)
    const result = await processFileInternal(fileId, file)
    console.log(`[Worker] processFileInternal完了: ${file.name}`, {
      hasThumbnail: !!result.thumbnail,
      thumbnailSize: result.thumbnail?.byteLength,
    })
    
    // 結果をメインスレッドに通知
    self.postMessage({
      type: 'file-completed',
      fileId,
      fileName: file.name,
      result: result.fileData,
      thumbnail: result.thumbnail,
    } as WorkerMessage, [result.fileData.data, result.thumbnail]) // Transferableオブジェクトとして転送
    
    console.log(`[Worker] processFile完了: ${file.name}`)
    // Comlinkが返り値をシリアライズできないため、postMessageのみを使用
    // 返り値は空のオブジェクト（メインスレッドではpostMessageで受け取ったデータを使用）
    return {} as any
  } catch (error) {
    console.error(`[Worker] processFileエラー: ${file.name}`, error)
    console.error('[Worker] エラー詳細:', {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      name: error instanceof Error ? error.name : typeof error,
    })
    
    // エラーを通知
    self.postMessage({
      type: 'file-error',
      fileId,
      fileName: file.name,
      error: error instanceof Error ? error.message : String(error),
    } as WorkerMessage)
    
    throw error
  }
}

// Comlinkで公開
Comlink.expose({
  processFile,
})

