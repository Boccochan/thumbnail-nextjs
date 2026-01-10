'use client'

import { useState, useCallback, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import { generateThumbnail } from '@/utils/thumbnail'

interface FileItem {
  id: string
  file: File
  thumbnail: string | null
  status: 'processing' | 'completed' | 'error'
}

export default function Home() {
  const [files, setFiles] = useState<FileItem[]>([])

  // コンポーネントのアンマウント時にblob URLを解放
  useEffect(() => {
    return () => {
      files.forEach((fileItem) => {
        if (fileItem.thumbnail) {
          URL.revokeObjectURL(fileItem.thumbnail)
        }
      })
    }
  }, [files])

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    const newFiles: FileItem[] = acceptedFiles.map((file) => ({
      id: `${Date.now()}-${Math.random()}`,
      file,
      thumbnail: null,
      status: 'processing' as const,
    }))

    setFiles((prev) => [...prev, ...newFiles])

    // 低スペックデバイス対応: 同時処理数を制限（メモリ使用量を抑制）
    // 最大3ファイルまで同時処理（RAM 2-3GBのデバイスを考慮）
    const MAX_CONCURRENT_PROCESSING = 3
    const processQueue: FileItem[] = [...newFiles]
    let activeCount = 0

    const processNext = async () => {
      if (activeCount >= MAX_CONCURRENT_PROCESSING || processQueue.length === 0) {
        return
      }

      const fileItem = processQueue.shift()
      if (!fileItem) {
        return
      }

      activeCount++
      try {
        const thumbnail = await generateThumbnail(fileItem.file)
        setFiles((prev) =>
          prev.map((item) =>
            item.id === fileItem.id
              ? { ...item, thumbnail, status: 'completed' as const }
              : item
          )
        )
      } catch (error) {
        console.error('サムネイル生成エラー:', error)
        setFiles((prev) =>
          prev.map((item) =>
            item.id === fileItem.id
              ? { ...item, status: 'error' as const }
              : item
          )
        )
      } finally {
        activeCount--
        // 次のファイルを処理
        processNext()
      }
    }

    // 初期処理を開始（最大3つまで同時実行）
    for (let i = 0; i < Math.min(MAX_CONCURRENT_PROCESSING, newFiles.length); i++) {
      processNext()
    }
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'image/png': ['.png'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'application/pdf': ['.pdf'],
    },
    maxSize: 20 * 1024 * 1024, // 20MB
    maxFiles: 10,
    multiple: true,
  })

  // ファイル削除時にblob URLを解放
  const removeFile = useCallback((id: string) => {
    setFiles((prev) => {
      const fileToRemove = prev.find((item) => item.id === id)
      if (fileToRemove?.thumbnail) {
        URL.revokeObjectURL(fileToRemove.thumbnail)
      }
      return prev.filter((item) => item.id !== id)
    })
  }, [])

  return (
    <div className="container">
      <h1>ファイルアップロード</h1>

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
        {files.map((fileItem) => (
          <div key={fileItem.id} className="file-card">
            <div className="file-header">
              <span className="file-name">{fileItem.file.name}</span>
              <button
                type="button"
                className="remove-button"
                onClick={() => removeFile(fileItem.id)}
              >
                ×
              </button>
            </div>
            <div className="thumbnail-container">
              {fileItem.status === 'processing' && (
                <div className="processing">作成中...</div>
              )}
              {fileItem.status === 'completed' && fileItem.thumbnail && (
                <img
                  src={fileItem.thumbnail}
                  alt={fileItem.file.name}
                  className="thumbnail"
                />
              )}
              {fileItem.status === 'error' && (
                <div className="error">エラーが発生しました</div>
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

