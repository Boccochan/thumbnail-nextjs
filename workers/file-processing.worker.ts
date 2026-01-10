import * as Comlink from 'comlink'
import * as pdfjsLib from 'pdfjs-dist'
import type { FileId } from '@/types/file-processing'

// PDF.jsのWorkerを設定
pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`

const MAX_THUMBNAIL_SIZE = 384
const PDF_RENDER_SCALE = 1.0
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
   */
  processFile(fileId: FileId, file: File): Promise<{ file: File; thumbnail: ArrayBuffer }>
}

/**
 * 画像をリサイズしてJPGに圧縮
 */
async function resizeImage(imageData: ArrayBuffer | Blob, maxSize: number = MAX_THUMBNAIL_SIZE): Promise<ArrayBuffer> {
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
 * PDFの1ページ目を画像に変換
 */
async function pdfToImage(arrayBuffer: ArrayBuffer): Promise<ArrayBuffer> {
  // PDF.jsでPDFを読み込み
  const loadingTask = pdfjsLib.getDocument({
    data: arrayBuffer,
    verbosity: 0
  })
  
  const pdf = await loadingTask.promise
  const page = await pdf.getPage(1)
  
  // ビューポートを取得
  const viewport = page.getViewport({ scale: PDF_RENDER_SCALE })
  
  // OffscreenCanvasを使用（Worker内ではOffscreenCanvasが使用可能）
  const canvas = new OffscreenCanvas(viewport.width, viewport.height)
  const context = canvas.getContext('2d')
  
  if (!context) {
    throw new Error('Canvas context not available')
  }
  
  // PDFをレンダリング
  await page.render({
    canvasContext: context as any, // OffscreenCanvasRenderingContext2D
    viewport: viewport
  }).promise
  
  // JPEGに圧縮してBlobを生成
  const blob = await canvas.convertToBlob({
    type: 'image/jpeg',
    quality: JPEG_QUALITY
  })
  
  return await blob.arrayBuffer()
}

/**
 * サムネイルを生成（バックグラウンドで圧縮処理）
 */
async function generateThumbnail(file: File): Promise<ArrayBuffer> {
  const arrayBuffer = await file.arrayBuffer()
  
  if (file.type === 'application/pdf') {
    // PDFの場合: 1ページ目を画像に変換してからリサイズ
    const imageBuffer = await pdfToImage(arrayBuffer)
    return await resizeImage(imageBuffer, MAX_THUMBNAIL_SIZE)
  } else if (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/jpg') {
    // 画像の場合: リサイズして圧縮
    return await resizeImage(arrayBuffer, MAX_THUMBNAIL_SIZE)
  } else {
    throw new Error('Unsupported file type: ' + file.type)
  }
}

/**
 * 単一ファイルを処理（サムネイル生成を含む）
 */
async function processFileInternal(fileId: FileId, file: File): Promise<{ file: File; thumbnail: ArrayBuffer }> {
  // サムネイルを生成（バックグラウンドで圧縮処理）
  const thumbnailBuffer = await generateThumbnail(file)
  
  // 元のファイルデータも保持
  const arrayBuffer = await file.arrayBuffer()
  
  // 処理結果をFileオブジェクトとして返す
  const processedBlob = new Blob([arrayBuffer], { type: file.type })
  const processedFile = new File(
    [processedBlob],
    `processed_${file.name}`,
    { type: file.type, lastModified: Date.now() }
  )
  
  return {
    file: processedFile,
    thumbnail: thumbnailBuffer
  }
}

/**
 * Worker API実装（Comlink経由で呼ばれる）
 */
async function processFile(fileId: FileId, file: File): Promise<{ file: File; thumbnail: ArrayBuffer }> {
  // 処理開始を通知
  self.postMessage({
    type: 'file-started',
    fileId,
    fileName: file.name,
  } as WorkerMessage)
  
  try {
    // ファイル処理（サムネイル生成を含む）
    const result = await processFileInternal(fileId, file)
    
    // FileオブジェクトはpostMessageで送信できないため、ArrayBufferに変換
    const fileArrayBuffer = await result.file.arrayBuffer()
    const fileData = {
      name: result.file.name,
      type: result.file.type,
      lastModified: result.file.lastModified,
      size: result.file.size,
      data: fileArrayBuffer,
    }
    
    // 結果をメインスレッドに通知
    self.postMessage({
      type: 'file-completed',
      fileId,
      fileName: file.name,
      result: fileData,
      thumbnail: result.thumbnail,
    } as WorkerMessage, [fileArrayBuffer, result.thumbnail]) // Transferableオブジェクトとして転送
    
    return result
  } catch (error) {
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

