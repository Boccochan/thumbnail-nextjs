// pdfjs-distは動的インポートで使用（Workerを無効化するため）

// サムネイル生成（低スペックデバイス対応）

/**
 * サーバー側にログを送信（開発環境でのデバッグ用）
 */
export async function sendLog(level: 'log' | 'warn' | 'error', message: string, data?: any): Promise<void> {
  try {
    await fetch('/api/log', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        level,
        message,
        data: data ? (typeof data === 'object' ? JSON.parse(JSON.stringify(data)) : data) : undefined,
      }),
    }).catch(() => {
      // サーバーに送信できなくてもエラーにしない
    })
  } catch {
    // エラーを無視
  }
}

const MAX_THUMBNAIL_SIZE = 384
// 低スペックデバイス対応: PDFレンダリングのscaleを0.7に制限（384pxサムネイルには十分）
// scale: 2.0だとメモリ使用量が4倍、1.0でもA4サイズで約2MB、0.7なら約1MB（RGBA）
// iPhone SE（3-4GB RAM）のような低メモリデバイス向けの最適化
const PDF_RENDER_SCALE = 0.7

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
 * PDFの1ページ目を画像に変換（メインスレッドで実行）
 */
export async function pdfToImage(file: File): Promise<string> {
  let arrayBuffer: ArrayBuffer | null = null
  try {
    await sendLog('log', '[pdfToImage] 開始', { fileName: file.name, fileSize: file.size })
    
    // PDF.jsをWebpack用エントリーポイントからインポート（Workerが自動設定される）
    await sendLog('log', '[pdfToImage] pdfjs-dist/webpack.mjs をインポート中...')
    // @ts-ignore - pdfjs-dist/webpack.mjsには型定義がない
    const pdfjsLib = await import('pdfjs-dist/webpack.mjs')
    await sendLog('log', '[pdfToImage] pdfjs-dist/webpack.mjs のインポート完了')
    
    // 大きなPDFファイルの読み込み（メモリ使用量に注意）
    await sendLog('log', '[pdfToImage] ArrayBufferに変換中...')
    arrayBuffer = await file.arrayBuffer()
    await sendLog('log', '[pdfToImage] ArrayBuffer変換完了', { byteLength: arrayBuffer.byteLength })
    
    // メインスレッドを解放（重い処理の前）
    await yieldToMain()
    
    // PDF処理（Workerを使用）
    await sendLog('log', '[pdfToImage] getDocument実行中...')
    const pdf = await pdfjsLib.getDocument({ 
      data: arrayBuffer,
      verbosity: 0, // ログを無効化してパフォーマンス向上
    }).promise
    await sendLog('log', '[pdfToImage] getDocument完了', { numPages: pdf.numPages })
    
    // メインスレッドを解放
    await yieldToMain()
    
    await sendLog('log', '[pdfToImage] 1ページ目を取得中...')
    const page = await pdf.getPage(1)
    await sendLog('log', '[pdfToImage] ページ取得完了')
    
    // メインスレッドを解放
    await yieldToMain()
    
    // 低スペックデバイス対応: scaleを0.7に最適化（384pxサムネイルには十分）
    // scale: 2.0だとメモリ使用量が4倍になり、処理時間も4倍になる
    // 例: A4サイズ(595×842pt)の場合
    //   scale: 2.0 → 1190×1684px → 約8MB（RGBA）
    //   scale: 1.0 → 595×842px → 約2MB（RGBA）
    //   scale: 0.7 → 416×589px → 約1MB（RGBA）
    await sendLog('log', '[pdfToImage] viewport計算中...')
    const viewport = page.getViewport({ scale: PDF_RENDER_SCALE })
    await sendLog('log', '[pdfToImage] viewport計算完了', { width: viewport.width, height: viewport.height })
    
    await sendLog('log', '[pdfToImage] Canvas作成中...')
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')

    if (!context) {
      await sendLog('error', '[pdfToImage] Canvas context取得失敗')
      throw new Error('Canvas context not available')
    }
    await sendLog('log', '[pdfToImage] Canvas作成完了')

    canvas.height = viewport.height
    canvas.width = viewport.width
    await sendLog('log', '[pdfToImage] Canvasサイズ設定完了', { width: canvas.width, height: canvas.height })

    // メインスレッドを解放（レンダリング前）
    await yieldToMain()

    // PDFレンダリング（メインスレッドで実行）
    await sendLog('log', '[pdfToImage] PDFレンダリング開始...')
    
    // タイムアウト付きでレンダリングを実行（古いSafari対策）
    const TIMEOUT_MS = 3000 // 3秒でタイムアウト
    const renderTask = page.render({
      canvas: canvas,
      canvasContext: context,
      viewport: viewport,
    })
    const renderPromise = renderTask.promise

    let timeoutId: NodeJS.Timeout | null = null
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        // タイムアウト時はレンダリングをキャンセル
        try {
          renderTask.cancel()
          console.log('[pdfToImage] PDFレンダリングをキャンセルしました（タイムアウト）')
        } catch (cancelError) {
          console.warn('[pdfToImage] PDFレンダリングキャンセルエラー:', cancelError)
        }
        reject(new Error('プレビューを表示できません'))
      }, TIMEOUT_MS)
    })

    try {
      const renderStartTime = Date.now()
      await Promise.race([renderPromise, timeoutPromise])
      // タイムアウトが発生しなかった場合、タイマーをクリア
      if (timeoutId) {
        clearTimeout(timeoutId)
      }
      const renderTime = Date.now() - renderStartTime
      await sendLog('log', '[pdfToImage] PDFレンダリング完了', { renderTime })
    } catch (renderError) {
      // タイムアウトが発生した場合もタイマーをクリア（念のため）
      if (timeoutId) {
        clearTimeout(timeoutId)
      }
      await sendLog('error', '[pdfToImage] PDFレンダリングエラー', {
        error: renderError instanceof Error ? renderError.message : String(renderError),
        stack: renderError instanceof Error ? renderError.stack : undefined,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        userAgent: navigator.userAgent,
      })
      throw renderError
    }

    // メインスレッドを解放（レンダリング後）
    await yieldToMain()

    // ArrayBufferを早期解放（メモリリーク防止）
    arrayBuffer = null

    // toBlob処理
    await sendLog('log', '[pdfToImage] toBlob処理開始...')
    return new Promise<string>((resolve, reject) => {
      canvas.toBlob(
        async (blob) => {
          if (!blob) {
            await sendLog('error', '[pdfToImage] toBlob失敗: blobがnull')
            reject(new Error('Failed to create blob from PDF'))
            return
          }
          await sendLog('log', '[pdfToImage] toBlob成功', { blobSize: blob.size })
          const url = URL.createObjectURL(blob)
          await sendLog('log', '[pdfToImage] ObjectURL作成完了', { url })
          resolve(url)
        },
        'image/jpeg',
        0.85 // 低スペックデバイス対応: 品質を0.9から0.85に下げてファイルサイズと処理時間を削減
      )
    })
  } catch (error) {
    await sendLog('error', '[pdfToImage] エラー発生', { 
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined
    })
    throw error
  } finally {
    // メモリリーク防止: ArrayBufferの参照を明示的にクリア
    arrayBuffer = null
    await sendLog('log', '[pdfToImage] クリーンアップ完了')
  }
}

/**
 * ファイルからサムネイルを生成（PDFの画像変換はメインスレッドで実行）
 */
export async function generateThumbnail(file: File): Promise<string> {
  if (typeof window === 'undefined') {
    throw new Error('generateThumbnail can only be called in the browser')
  }

  if (file.type === 'application/pdf') {
    // PDFの場合: メインスレッドで処理
    const imageUrl = await pdfToImage(file)
    return resizeImage(imageUrl, MAX_THUMBNAIL_SIZE)
  } else if (file.type === 'image/png' || file.type === 'image/jpeg') {
    // 画像の場合: 処理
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
