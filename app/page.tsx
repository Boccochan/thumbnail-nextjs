'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import { useDropzone } from 'react-dropzone'
import { useThumbnail, type ThumbnailResult } from '@/hooks/useThumbnail'
import { generateFileHash } from '@/utils/fileHash'
import { removeCrashedFile } from '@/hooks/useThumbnail/crashTracker'

/**
 * サムネイル結果の表示用型
 */
interface ThumbnailDisplayResult {
  id: string
  file: File
  fileName: string
  thumbnailUrl: string | null
  error: string | null
}

export default function Home() {
  const { createThumbnails, isProcessing, isReady } = useThumbnail()
  const [thumbnails, setThumbnails] = useState<ThumbnailDisplayResult[]>([])
  const thumbnailsRef = useRef(thumbnails)

  // thumbnailsの最新値をrefに保持
  useEffect(() => {
    thumbnailsRef.current = thumbnails
  }, [thumbnails])

  // コンポーネントアンマウント時にObjectURLをクリーンアップ
  useEffect(() => {
    return () => {
      thumbnailsRef.current.forEach((result) => {
        if (result.thumbnailUrl) {
          URL.revokeObjectURL(result.thumbnailUrl)
        }
      })
    }
  }, [])

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return

    try {
      // hash付きFile配列を生成
      const filesWithHash = await Promise.all(
        acceptedFiles.map(async (file) => {
          const hash = await generateFileHash(file)
          return Object.assign(file, { hash })
        })
      )

      // サムネイル生成
      const results: ThumbnailResult[] = await createThumbnails(filesWithHash)

      // 結果をThumbnailDisplayResult形式に変換して追加
      const newResults: ThumbnailDisplayResult[] = results.map((result) => {
        if (result.success) {
          // 成功時: thumbnail FileからURLを生成
          const thumbnailUrl = result.file.thumbnail
            ? URL.createObjectURL(result.file.thumbnail)
            : null

          return {
            id: result.file.hash,
            file: result.file,
            fileName: result.file.name,
            thumbnailUrl,
            error: null,
          }
        } else {
          // エラー時: エラーメッセージを表示
          return {
            id: result.file.hash,
            file: result.file,
            fileName: result.file.name,
            thumbnailUrl: null,
            error: result.error,
          }
        }
      })

      setThumbnails((prev) => [...prev, ...newResults])
    } catch (error) {
      console.error('ファイル処理エラー:', error)
      
      // 予期しないエラー時も結果に含める
      const errorResults: ThumbnailDisplayResult[] = acceptedFiles.map((file) => ({
        id: `${Date.now()}-${Math.random()}`,
        file,
        fileName: file.name,
        thumbnailUrl: null,
        error: error instanceof Error ? error.message : 'サムネイルの生成に失敗しました',
      }))
      
      setThumbnails((prev) => [...prev, ...errorResults])
    }
  }, [createThumbnails])

  // ファイル削除
  const removeThumbnail = useCallback((id: string) => {
    setThumbnails((prev) => {
      const updated = prev.filter((result) => {
        if (result.id === id) {
          // URLを解放
          if (result.thumbnailUrl) {
            URL.revokeObjectURL(result.thumbnailUrl)
          }
          return false
        }
        return true
      })
      return updated
    })
  }, [])

  // エラー時にクラッシュ情報を削除してサムネイルを再生成
  const retryThumbnail = useCallback(async (result: ThumbnailDisplayResult) => {
    if (!result.error) return

    // クラッシュ情報を削除
    removeCrashedFile(result.id)

    // サムネイルを再生成
    try {
      const fileWithHash = Object.assign(result.file, { hash: result.id })
      const results: ThumbnailResult[] = await createThumbnails([fileWithHash])
      
      if (results.length > 0 && results[0].success) {
        // 成功時: サムネイルを更新
        const thumbnailUrl = results[0].file.thumbnail
          ? URL.createObjectURL(results[0].file.thumbnail)
          : null

        setThumbnails((prev) =>
          prev.map((item) =>
            item.id === result.id
              ? {
                  ...item,
                  thumbnailUrl,
                  error: null,
                }
              : item
          )
        )
      } else if (results.length > 0 && !results[0].success) {
        // 再生成も失敗した場合
        const errorResult = results[0]
        setThumbnails((prev) =>
          prev.map((item) =>
            item.id === result.id
              ? {
                  ...item,
                  error: errorResult.error,
                }
              : item
          )
        )
      }
    } catch (error) {
      console.error('サムネイル再生成エラー:', error)
    }
  }, [createThumbnails])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    disabled: !isReady,
    accept: {
      'image/png': ['.png'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'application/pdf': ['.pdf'],
    },
    maxSize: 21 * 1024 * 1024, // 20MB
    maxFiles: 10,
    multiple: true,
  })

  return (
    <div className="container">
      <h1>ファイルアップロード</h1>

      {/* スピナーオーバーレイ */}
      {isProcessing && (
        <div className="spinner-overlay">
          <div className="spinner" />
        </div>
      )}

      <div {...getRootProps()} className={`dropzone ${!isReady ? 'disabled' : ''}`}>
        <input {...getInputProps()} />
        <button type="button" className="upload-button" disabled={!isReady}>
          {isDragActive ? 'ファイルをドロップ' : 'ファイルを選択'}
        </button>
        <p className="hint">
          PDF, PNG, JPEG (最大20MB、10件まで)
        </p>
      </div>

      <div className="files-list">
        {thumbnails.map((result) => (
          <div 
            key={result.id} 
            className={`file-card ${result.error ? 'error-card' : ''}`}
            onClick={result.error ? () => retryThumbnail(result) : undefined}
          >
            <div className="file-header">
              <span className="file-name">{result.fileName}</span>
              <button
                type="button"
                className="remove-button"
                onClick={(e) => {
                  e.stopPropagation()
                  removeThumbnail(result.id)
                }}
              >
                ×
              </button>
            </div>
            <div className="thumbnail-container">
              {!result.thumbnailUrl && !result.error && (
                <div className="processing">読み込み中...</div>
              )}
              {result.thumbnailUrl && (
                <img
                  src={result.thumbnailUrl}
                  className="thumbnail"
                  onError={() => {
                    console.error('Image load error:')
                  }}
                />
              )}
              {result.error && (
                <div className="error">
                  {result.error}
                  <div className="error-hint">タップして再試行</div>
                </div>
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

        .dropzone:hover:not(.disabled) {
          border-color: #0070f3;
        }

        .dropzone.disabled {
          cursor: not-allowed;
          opacity: 0.6;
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

        .upload-button:hover:not(:disabled) {
          background-color: #0051cc;
        }

        .upload-button:disabled {
          background-color: #ccc;
          cursor: not-allowed;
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
          box-sizing: border-box;  // パディングとボーダーを幅に含める
        }

        .file-card.error-card {
          cursor: pointer;
          transition: background-color 0.2s;
        }

        .file-card.error-card:hover {
          background-color: #f9f9f9;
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
          max-width: 400px;  // 最大幅を400pxに制限
          min-height: 200px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #f5f5f5;
          border-radius: 4px;
          box-sizing: border-box;  // パディングとボーダーを幅に含める
          margin: 0 auto;  // 中央揃え
        }

        .thumbnail {
          max-width: 100%;  // 親要素（.thumbnail-container）の幅を超えないように
          width: 100%;      // 親要素の幅に合わせる
          height: auto;     // 高さは自動調整（アスペクト比を維持）
          object-fit: contain;  // アスペクト比を維持してコンテナ内に収める
          border-radius: 4px;
          display: block;   // インライン要素の余白を防ぐ
        }

        .processing {
          color: #666;
          font-size: 14px;
        }

        .error {
          color: #f00;
          font-size: 14px;
          text-align: center;
        }

        .error-hint {
          margin-top: 8px;
          font-size: 12px;
          color: #666;
        }
      `}</style>
    </div>
  )
}
