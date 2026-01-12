/**
 * PDFファイルのサムネイル生成
 */
import type { FileWithHash, FileWithThumbnail } from '../types'
import type { ThumbnailWorkerApi } from '../types'
import * as Comlink from 'comlink'
import { 
  ERROR_MESSAGES,
  IMAGE_PROCESSING,
  MIME_TYPES,
  CANVAS_CONFIG,
  NUMERIC_CONSTANTS,
  THUMBNAIL_TIMEOUT_MS,
  normalizeErrorMessage,
  yieldToMain,
  withTimeout,
} from '../common'
import { generateThumbnailFromImage } from './image'

/**
 * PDFの1ページ目を画像Blobに変換（メインスレッドで実行）
 */
async function convertPdfFirstPageToImageBlob(file: File): Promise<Blob> {
  // PDF.jsをインポート
  // @ts-ignore - pdfjs-dist/webpack.mjsには型定義がない
  const pdfjsLib = await import('pdfjs-dist/webpack.mjs')
  
  // ArrayBufferに変換
  const arrayBuffer = await file.arrayBuffer()
  
  await yieldToMain()
  
  const pdf = await pdfjsLib.getDocument({ 
    data: arrayBuffer,
    verbosity: NUMERIC_CONSTANTS.PDF_VERBOSITY_NONE,
  }).promise
  
  await yieldToMain()
  
  const page = await pdf.getPage(NUMERIC_CONSTANTS.PDF_FIRST_PAGE)
  await yieldToMain()
  
  const viewport = page.getViewport({ scale: IMAGE_PROCESSING.PDF_RENDER_SCALE })
  
  const canvas = document.createElement('canvas')
  const context = canvas.getContext(CANVAS_CONFIG.CONTEXT_2D)

  if (!context) {
    throw new Error(ERROR_MESSAGES.CANVAS_CONTEXT_NOT_AVAILABLE)
  }

  canvas.height = viewport.height
  canvas.width = viewport.width
  
  await yieldToMain()
  
  const renderTask = page.render({
    canvas,
    canvasContext: context,
    viewport,
  })
  const renderPromise = renderTask.promise

  try {
    await withTimeout(
      renderPromise,
      THUMBNAIL_TIMEOUT_MS,
      ERROR_MESSAGES.PREVIEW_NOT_AVAILABLE
    )
  } catch (renderError) {
    if (renderError instanceof Error && renderError.message === ERROR_MESSAGES.PREVIEW_NOT_AVAILABLE) {
      try {
        renderTask.cancel()
      } catch {
        // キャンセルエラーは無視
      }
    }
    throw renderError
  }

  await yieldToMain()

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(ERROR_MESSAGES.FAILED_TO_CREATE_BLOB_FROM_PDF))
          return
        }
        resolve(blob)
      },
      MIME_TYPES.JPEG,
      IMAGE_PROCESSING.JPEG_QUALITY
    )
  })
}

/**
 * PDFからサムネイルを生成
 */
export const generateThumbnailFromPdf = async (
  file: FileWithHash,
  worker: Comlink.Remote<ThumbnailWorkerApi>
): Promise<FileWithThumbnail> => {
  try {
    const blob = await convertPdfFirstPageToImageBlob(file)
    
    // Fileオブジェクトを作成
    const imageFileBase = new File([blob], `${file.name}.jpg`, {
      type: MIME_TYPES.JPEG,
      lastModified: file.lastModified,
    })
    
    // FileWithHash型のオブジェクトを明示的に構築
    const imageFile: FileWithHash = Object.assign(imageFileBase, {
      hash: file.hash,
    })

    return generateThumbnailFromImage(imageFile, worker)
  } catch (error) {
    const errorMessage = normalizeErrorMessage(error, ERROR_MESSAGES.THUMBNAIL_GENERATION_FAILED)
    throw new Error(errorMessage)
  }
}

