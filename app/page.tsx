'use client'

import { useState, useCallback, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import { useFileProcessingContext } from '@/contexts/FileProcessingContext'
import type { FileResult } from '@/contexts/FileProcessingContext'

/**
 * サムネイル画像コンポーネント（エラーハンドリング付き）
 */
const ThumbnailImage = ({ src, alt }: { src: string; alt: string }) => {
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    setHasError(false)
  }, [src])

  if (hasError) {
    return <div className="error">プレビューを表示できませんでした</div>
  }

  return (
    <img
      src={src}
      alt={alt}
      className="thumbnail"
      onError={() => {
        console.error('Image load error:', src)
        setHasError(true)
      }}
    />
  )
}

export default function Home() {
  const { processFiles, getFileResults, isProcessing, isWorkerSupported } = useFileProcessingContext()
  const [fileResults, setFileResults] = useState<FileResult[]>([])

  // 処理結果を取得
  useEffect(() => {
    const results = getFileResults()
    setFileResults(results)
  }, [getFileResults])

  // コンポーネントのアンマウント時にblob URLを解放
  useEffect(() => {
    return () => {
      fileResults.forEach((result) => {
        if (result.thumbnail) {
          URL.revokeObjectURL(result.thumbnail)
        }
      })
    }
  }, [fileResults])

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return

    try {
      if (!isWorkerSupported) {
        throw new Error('Web Worker is not supported on this device')
      }

      // processFilesを呼び出す（結果配列が返される）
      const results = await processFiles(acceptedFiles)
      
      // 結果を更新
      setFileResults((prev) => [...prev, ...results])
    } catch (error) {
      console.error('ファイル処理エラー:', error)
    }
  }, [processFiles, isWorkerSupported])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'image/png': ['.png'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'application/pdf': ['.pdf'],
    },
    maxSize: 21 * 1024 * 1024, // 20MB
    maxFiles: 10,
    multiple: true,
  })

  // ファイル削除時にblob URLを解放
  const removeFile = useCallback((fileId: string) => {
    setFileResults((prev) => {
      const updated = prev.filter((result) => {
        if (result.fileId === fileId) {
          if (result.thumbnail) {
            URL.revokeObjectURL(result.thumbnail)
          }
          return false
        }
        return true
      })
      return updated
    })
  }, [])

  return (
    <div className="container">
      <h1>ファイルアップロード</h1>

      {/* スピナーオーバーレイ */}
      {isProcessing && (
        <div className="spinner-overlay">
          <div className="spinner" />
        </div>
      )}

      <div {...getRootProps()} className="dropzone">
        <input {...getInputProps()} />
        <button type="button" className="upload-button">
          {isDragActive ? 'ファイルをドロップ' : 'ファイルを選択'}
        </button>
        <p className="hint">
          PDF, PNG, JPEG (最大20MB、10件まで)
        </p>
      </div>

      <div className="files-list">
        {fileResults.map((result) => (
          <div key={result.fileId} className="file-card">
            <div className="file-header">
              <span className="file-name">{result.fileName}</span>
              <button
                type="button"
                className="remove-button"
                onClick={() => removeFile(result.fileId)}
              >
                ×
              </button>
            </div>
            <div className="thumbnail-container">
              {!result.thumbnail && !result.error && (
                <div className="processing">読み込み中...</div>
              )}
              {result.thumbnail && (
                <ThumbnailImage
                  src={result.thumbnail}
                  alt={result.fileName}
                />
              )}
              {result.error && (
                <div className="error">{result.error}</div>
              )}
            </div>
          </div>
        ))}
      </div>

      <style jsx>{`
        .container {
          max-width: 100%;
          padding: 20px;
          margin: 0 auto;
          position: relative;
        }

        .spinner-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background-color: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 9999;
        }

        .spinner {
          width: 50px;
          height: 50px;
          border: 4px solid #f3f3f3;
          border-top: 4px solid #0070f3;
          border-radius: 50%;
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }

        h1 {
          font-size: 24px;
          margin-bottom: 20px;
          text-align: center;
        }

        .dropzone {
          border: 2px dashed #ccc;
          border-radius: 8px;
          padding: 40px;
          text-align: center;
          margin-bottom: 30px;
          cursor: pointer;
          transition: border-color 0.3s;
        }

        .dropzone:hover {
          border-color: #0070f3;
        }

        .upload-button {
          background-color: #0070f3;
          color: white;
          border: none;
          padding: 12px 24px;
          font-size: 16px;
          border-radius: 6px;
          cursor: pointer;
          font-weight: 500;
        }

        .upload-button:hover {
          background-color: #0051cc;
        }

        .hint {
          margin-top: 10px;
          color: #666;
          font-size: 14px;
        }

        .files-list {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        .file-card {
          border: 1px solid #e0e0e0;
          border-radius: 8px;
          padding: 16px;
          background: white;
          box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
        }

        .file-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 12px;
        }

        .file-name {
          font-size: 14px;
          color: #333;
          word-break: break-all;
        }

        .remove-button {
          background: none;
          border: none;
          font-size: 24px;
          color: #999;
          cursor: pointer;
          padding: 0;
          width: 30px;
          height: 30px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .remove-button:hover {
          color: #f00;
        }

        .thumbnail-container {
          width: 100%;
          min-height: 200px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #f5f5f5;
          border-radius: 4px;
        }

        .thumbnail {
          max-width: 100%;
          max-height: 400px;
          object-fit: contain;
          border-radius: 4px;
        }

        .processing {
          color: #666;
          font-size: 14px;
        }

        .error {
          color: #f00;
          font-size: 14px;
        }
      `}</style>
    </div>
  )
}
