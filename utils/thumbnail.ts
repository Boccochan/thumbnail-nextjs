// サムネイル生成（メインスレッドをブロックしない、低スペックデバイス対応）
import * as pdfjsLib from 'pdfjs-dist'

// PDF.jsのワーカーを設定
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`
}

const MAX_THUMBNAIL_SIZE = 384
// 低スペックデバイス対応: PDFレンダリングのscaleを1.0に制限（384pxサムネイルには十分）
// scale: 2.0だとメモリ使用量が4倍になるため、1.0に最適化
const PDF_RENDER_SCALE = 1.0

/**
 * メインスレッドのブロックを最小化するために、処理を分割して実行
 * requestIdleCallbackまたはsetTimeoutを使用してフレーム間に処理を分散
 * 低スペックデバイス対応: タイムアウトを短く設定してUI応答性を維持
 */
function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(() => resolve(), { timeout: 100 })
    } else {
      setTimeout(() => resolve(), 0)
    }
  })
}

/**
 * 画像をリサイズしてJPGに変換（非同期で処理、低スペックデバイス対応）
 */
async function resizeImage(
  imageUrl: string,
  maxSize: number = MAX_THUMBNAIL_SIZE
): Promise<string> {
  // 画像の読み込みを非同期で実行
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Failed to load image'))
    image.src = imageUrl
  })

  // リサイズサイズを計算
  let width = img.width
  let height = img.height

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

  // メモリ効率のため、大きな画像の場合は処理前にyield
  const isLargeImage = img.width * img.height > 1024 * 1024 // 1MP以上
  if (isLargeImage) {
    await yieldToMain()
  }

  // Canvas処理（低スペックデバイス対応: 処理前にyield）
  await yieldToMain()
  
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas context not available')
  }

  // 画像の描画（大きな画像の場合はこの処理が重いが、Canvas APIの制約上同期的に実行される）
  ctx.drawImage(img, 0, 0, width, height)

  // toBlob処理（非同期、低スペックデバイスでは時間がかかる可能性があるためyield後実行）
  await yieldToMain()

  return new Promise<string>((resolve, reject) => {
    // toBlobは同期的に実行されるため、setTimeoutでラップ
    setTimeout(() => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to create blob'))
            return
          }
          const url = URL.createObjectURL(blob)
          resolve(url)
        },
        'image/jpeg',
        0.85 // 低スペックデバイス対応: 品質を0.9から0.85に下げてファイルサイズと処理時間を削減
      )
    }, 0)
  })
}

/**
 * PDFの1ページ目を画像に変換（非同期で処理、低スペックデバイス対応）
 */
async function pdfToImage(file: File): Promise<string> {
  // 処理開始前にyield（UI応答性を維持）
  await yieldToMain()
  
  let arrayBuffer: ArrayBuffer | null = null
  try {
    // 大きなPDFファイルの読み込み（メモリ使用量に注意）
    arrayBuffer = await file.arrayBuffer()
    
    // PDF処理（Workerで実行されるため、メインスレッドはブロックされない）
    await yieldToMain()
    const pdf = await pdfjsLib.getDocument({ 
      data: arrayBuffer,
      // 低スペックデバイス対応: メモリ使用量を削減
      verbosity: 0 // ログを無効化してパフォーマンス向上
    }).promise
    
    const page = await pdf.getPage(1)
    
    // 低スペックデバイス対応: scaleを1.0に最適化（384pxサムネイルには十分）
    // scale: 2.0だとメモリ使用量が4倍になり、処理時間も4倍になる
    // 例: A4サイズ(595×842pt)の場合
    //   scale: 2.0 → 1190×1684px → 約8MB（RGBA）
    //   scale: 1.0 → 595×842px → 約2MB（RGBA）
    const viewport = page.getViewport({ scale: PDF_RENDER_SCALE })
    
    // Canvas作成前にyield
    await yieldToMain()
    
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('Canvas context not available')
    }

    canvas.height = viewport.height
    canvas.width = viewport.width

    // PDFレンダリング（この処理は重いが、PDF.jsのWorkerで処理されるためメインスレッドへの影響は限定的）
    await page.render({
      canvasContext: context,
      viewport: viewport,
    }).promise

    // レンダリング後、toBlob前にyield（メモリが解放されるまで待つ）
    await yieldToMain()

    // ArrayBufferを早期解放（メモリリーク防止）
    arrayBuffer = null

    // toBlob処理
    return new Promise<string>((resolve, reject) => {
      setTimeout(() => {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Failed to create blob from PDF'))
              return
            }
            const url = URL.createObjectURL(blob)
            resolve(url)
          },
          'image/jpeg',
          0.85 // 低スペックデバイス対応: 品質を0.9から0.85に下げてファイルサイズと処理時間を削減
        )
      }, 0)
    })
  } finally {
    // メモリリーク防止: ArrayBufferの参照を明示的にクリア
    arrayBuffer = null
  }
}

/**
 * ファイルからサムネイルを生成（非同期で処理、メインスレッドをブロックしない）
 */
export async function generateThumbnail(file: File): Promise<string> {
  if (typeof window === 'undefined') {
    throw new Error('generateThumbnail can only be called in the browser')
  }

  if (file.type === 'application/pdf') {
    // PDFの場合: 非同期で処理
    const imageUrl = await pdfToImage(file)
    return resizeImage(imageUrl, MAX_THUMBNAIL_SIZE)
  } else if (file.type === 'image/png' || file.type === 'image/jpeg') {
    // 画像の場合: 非同期で処理
    const imageUrl = URL.createObjectURL(file)
    try {
      return await resizeImage(imageUrl, MAX_THUMBNAIL_SIZE)
    } finally {
      URL.revokeObjectURL(imageUrl)
    }
  } else {
    throw new Error('Unsupported file type')
  }
}

/**
 * Workerをクリーンアップ（互換性のため残す）
 */
export function cleanupWorker(): void {
  // Workerを使わないため、何もしない
}
