import * as Comlink from 'comlink'
import { 
  FILE_TYPES, 
  ERROR_MESSAGES,
  ERROR_MESSAGE_FACTORIES,
  IMAGE_PROCESSING,
  MIME_TYPES,
  CANVAS_CONFIG,
  SUPPORTED_IMAGE_TYPES,
} from './common'

type SupportedImageMime = (typeof SUPPORTED_IMAGE_TYPES)[number]

const isSupportedImageType = (type: string): type is SupportedImageMime => {
  return SUPPORTED_IMAGE_TYPES.includes(type as SupportedImageMime)
}

/**
 * 画像をサムネイルサイズにリサイズしてJPGに圧縮
 * 縦長のキャンバスにアスペクト比を維持したまま中央配置
 */
const resizeImageToThumbnail = async (imageData: ArrayBuffer | Blob, maxSize: number = IMAGE_PROCESSING.MAX_THUMBNAIL_SIZE): Promise<ArrayBuffer> => {
  let imageBitmap: ImageBitmap | null = null
  
  try {
    // ImageBitmapの作成をtryブロック内で行う
    if (imageData instanceof ArrayBuffer) {
      const blob = new Blob([imageData])
      imageBitmap = await createImageBitmap(blob)
    } else {
      imageBitmap = await createImageBitmap(imageData)
    }

    const originalWidth = imageBitmap.width
    const originalHeight = imageBitmap.height

    // 縦長のキャンバスサイズを取得
    const canvasWidth = IMAGE_PROCESSING.THUMBNAIL_WIDTH
    const canvasHeight = IMAGE_PROCESSING.THUMBNAIL_HEIGHT

    // アスペクト比を維持しながら、縦長キャンバス内に収まるようにスケール
    const scale = Math.min(canvasWidth / originalWidth, canvasHeight / originalHeight)
    const scaledWidth = Math.round(originalWidth * scale)
    const scaledHeight = Math.round(originalHeight * scale)

    // 縦長のキャンバスを作成
    const canvas = new OffscreenCanvas(canvasWidth, canvasHeight)
    const ctx = canvas.getContext(CANVAS_CONFIG.CONTEXT_2D)
    
    if (!ctx) {
      throw new Error(ERROR_MESSAGES.CANVAS_CONTEXT_NOT_AVAILABLE)
    }

    // 背景を白で塗りつぶし（JPEGは透明をサポートしないため）
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, canvasWidth, canvasHeight)

    // 画像を中央に配置
    const x = (canvasWidth - scaledWidth) / 2
    const y = (canvasHeight - scaledHeight) / 2
    ctx.drawImage(imageBitmap, x, y, scaledWidth, scaledHeight)

    const blob = await canvas.convertToBlob({
      type: MIME_TYPES.JPEG,
      quality: IMAGE_PROCESSING.JPEG_QUALITY
    })
    
    return await blob.arrayBuffer()
  } finally {
    // 初期化済みの場合のみclose()を呼ぶ
    if (imageBitmap !== null) {
      imageBitmap.close()
    }
  }
}

/**
 * Worker API実装（Comlink経由で呼ばれる）
 */
const processImage = async (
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
    if (file.type === FILE_TYPES.PDF) {
        throw new Error(ERROR_MESSAGES.PDF_SHOULD_BE_CONVERTED)
    }

    if (!isSupportedImageType(file.type)) {
        throw new Error(
          ERROR_MESSAGE_FACTORIES.UNSUPPORTED_FILE_TYPE_WITH_TYPE(file.type)
        )
    }

    // ファイルを一度だけ読み込む（メモリ効率化）
    const arrayBuffer = await file.arrayBuffer()

    // サムネイルを生成
    const thumbnailBuffer = await resizeImageToThumbnail(
        arrayBuffer,
        IMAGE_PROCESSING.MAX_THUMBNAIL_SIZE
    )

    // ファイルデータをメタデータ付きで返す
    return {
        fileData: {
            name: file.name,
            type: file.type,
            lastModified: file.lastModified,
            size: file.size,
            data: arrayBuffer,
        },
        thumbnail: thumbnailBuffer,
    }
}

// Comlinkで公開
Comlink.expose({
  processImage,
})

