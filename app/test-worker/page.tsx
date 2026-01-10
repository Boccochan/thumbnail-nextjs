'use client'

import { useCallback, useState, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import { FileProcessingProvider, useFileProcessingContext } from '@/contexts/FileProcessingContext'
import { useProcessFiles } from '@/hooks/useProcessFiles'
import { useFileStatus } from '@/hooks/useFileStatus'
import type { FileId, ProcessableFile } from '@/types/file-processing'

/**
 * ファイルカードコンポーネント（IDで状態を取得）
 */
function FileCard({ fileId, originalFile }: { fileId: FileId; originalFile?: File }) {
  const { state, status, result, thumbnail, error, isProcessing, isCompleted, hasError } = useFileStatus(fileId)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  // プレビューURLの生成とクリーンアップ
  useEffect(() => {
    // サムネイルが利用可能な場合はそれを使用、なければ元のFileオブジェクトから生成
    if (thumbnail) {
      setPreviewUrl(thumbnail)
      return
    }
    
    // サムネイルがない場合は元のFileオブジェクトからプレビューを生成
    const fileToPreview = result || originalFile
    
    if (fileToPreview) {
      const url = URL.createObjectURL(fileToPreview)
      setPreviewUrl(url)
      return () => {
        URL.revokeObjectURL(url)
      }
    } else {
      setPreviewUrl(null)
    }
  }, [thumbnail, result, originalFile])

  if (!state) {
    return (
      <div style={{ padding: '15px', border: '1px solid #ddd', borderRadius: '8px', marginBottom: '10px' }}>
        ファイルが見つかりません (ID: {fileId})
      </div>
    )
  }

  // ファイルタイプを判定
  const fileName = state.fileName.toLowerCase()
  const isImage = fileName.endsWith('.png') || fileName.endsWith('.jpg') || fileName.endsWith('.jpeg')
  const isPdf = fileName.endsWith('.pdf')

  return (
    <div style={{ 
      padding: '15px', 
      border: '1px solid #ddd', 
      borderRadius: '8px', 
      marginBottom: '10px',
      backgroundColor: '#fff',
      boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div style={{ flex: 1 }}>
          <strong style={{ fontSize: '16px', display: 'block', marginBottom: '4px' }}>{state.fileName}</strong>
          <div style={{ fontSize: '12px', color: '#666' }}>
            {result ? `${(result.size / 1024).toFixed(2)}KB` : '処理中...'} • {state.fileName.split('.').pop()?.toUpperCase() || '不明'}
          </div>
        </div>
        <div style={{ marginLeft: '10px' }}>
          {isProcessing && <span style={{ color: '#ff9800', fontSize: '14px' }}>⏳ 処理中</span>}
          {isCompleted && <span style={{ color: '#4caf50', fontSize: '14px' }}>✅ 完了</span>}
          {hasError && <span style={{ color: '#f44336', fontSize: '14px' }}>❌ エラー</span>}
          {status === 'idle' && <span style={{ fontSize: '14px' }}>待機中</span>}
        </div>
      </div>

      {/* ファイルプレビュー */}
      <div style={{ 
        marginTop: '15px', 
        borderRadius: '4px', 
        overflow: 'hidden',
        backgroundColor: '#f5f5f5',
        minHeight: '200px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        {isProcessing && !previewUrl && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#999' }}>
            <div style={{ fontSize: '48px', marginBottom: '10px' }}>
              {isPdf ? '📄' : isImage ? '🖼️' : '📎'}
            </div>
            <div>処理中...</div>
          </div>
        )}
        
        {previewUrl && (isImage || (isPdf && thumbnail)) && (
          <img
            src={previewUrl}
            alt={state.fileName}
            style={{
              maxWidth: '100%',
              maxHeight: '400px',
              objectFit: 'contain',
              display: 'block'
            }}
          />
        )}

        {previewUrl && isPdf && !thumbnail && (
          <div style={{ padding: '20px', textAlign: 'center' }}>
            <div style={{ fontSize: '64px', marginBottom: '10px' }}>📄</div>
            <div style={{ color: '#666', marginBottom: '10px' }}>PDFファイル</div>
            <a
              href={previewUrl}
              download={result?.name || state.fileName}
              style={{
                display: 'inline-block',
                padding: '8px 16px',
                backgroundColor: '#0070f3',
                color: 'white',
                textDecoration: 'none',
                borderRadius: '4px',
                fontSize: '14px'
              }}
            >
              ダウンロード
            </a>
          </div>
        )}

        {!previewUrl && !isProcessing && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#999' }}>
            <div style={{ fontSize: '48px', marginBottom: '10px' }}>
              {isPdf ? '📄' : isImage ? '🖼️' : '📎'}
            </div>
            <div>プレビュー準備中...</div>
          </div>
        )}
      </div>

      {result && (
        <div style={{ marginTop: '10px', padding: '10px', backgroundColor: '#e8f5e9', borderRadius: '4px', fontSize: '12px' }}>
          <div><strong>処理完了:</strong> {result.name}</div>
          <div style={{ color: '#666', marginTop: '4px' }}>
            サイズ: {(result.size / 1024).toFixed(2)}KB • タイプ: {result.type || '不明'}
          </div>
        </div>
      )}

      {error && (
        <div style={{ marginTop: '10px', padding: '10px', backgroundColor: '#ffebee', borderRadius: '4px', color: '#f44336', fontSize: '14px' }}>
          <strong>エラー:</strong> {error}
        </div>
      )}
    </div>
  )
}

/**
 * ファイル処理フォーム
 */
function FileProcessingForm() {
  const { processFiles, isWorkerSupported } = useProcessFiles()
  const { getAllStates, clear } = useFileProcessingContext()
  const [fileMap, setFileMap] = useState<Map<FileId, File>>(new Map())

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return

    try {
      if (!isWorkerSupported) {
        throw new Error('Web Worker is not supported on this device')
      }

      // File配列をProcessableFileとして扱う
      const processableFiles: ProcessableFile[] = acceptedFiles
      
      // 処理開始（IDの配列を返す）
      const fileIds = await processFiles(processableFiles)
      
      // 元のFileオブジェクトへの参照を保持（プレビュー表示用）
      const newFileMap = new Map(fileMap)
      fileIds.forEach((fileId, index) => {
        newFileMap.set(fileId, acceptedFiles[index])
      })
      setFileMap(newFileMap)
    } catch (error) {
      alert(`エラー: ${error instanceof Error ? error.message : String(error)}`)
    }
  }, [processFiles, isWorkerSupported, fileMap])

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
    disabled: !isWorkerSupported,
  })

  // 全状態からIDリストを取得
  const allFileIds = Array.from(getAllStates().keys())

  return (
    <div>
      <div style={{ marginBottom: '20px' }}>
        <div
          {...getRootProps()}
          style={{
            border: `2px dashed ${isDragActive ? '#4caf50' : '#ddd'}`,
            borderRadius: '8px',
            padding: '40px',
            textAlign: 'center',
            cursor: isWorkerSupported ? 'pointer' : 'not-allowed',
            backgroundColor: isDragActive ? '#f1f8f4' : '#fafafa',
            transition: 'all 0.2s ease',
            opacity: isWorkerSupported ? 1 : 0.6,
          }}
        >
          <input {...getInputProps()} />
          <div style={{ fontSize: '18px', marginBottom: '10px' }}>
            {isDragActive ? (
              <span style={{ color: '#4caf50' }}>📁 ファイルをここにドロップ</span>
            ) : (
              <span>📎 ファイルを選択またはドラッグ&ドロップ</span>
            )}
          </div>
          <p style={{ fontSize: '14px', color: '#666', marginTop: '10px' }}>
            PDF, PNG, JPEG (最大20MB、10件まで)
          </p>
          <p style={{ fontSize: '12px', color: '#999', marginTop: '5px' }}>
            複数のファイルを選択して、バックグラウンドで処理されます。完了したものから順に結果が表示されます。
          </p>
        </div>
      </div>

      {!isWorkerSupported && (
        <div style={{ padding: '15px', backgroundColor: '#ffebee', borderRadius: '8px', color: '#f44336', marginBottom: '20px' }}>
          ⚠️ Web Worker is not supported on this device
        </div>
      )}

      {allFileIds.length > 0 && (
        <div style={{ marginBottom: '20px' }}>
          <button
            onClick={() => {
              // 全てのプレビューURLをクリーンアップ
              fileMap.forEach((file) => {
                // FileCardコンポーネント側でクリーンアップされるので、ここでは不要
              })
              setFileMap(new Map())
              clear()
            }}
            style={{
              padding: '10px 20px',
              fontSize: '16px',
              backgroundColor: '#666',
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            全てクリア
          </button>
        </div>
      )}

      {/* 各ファイルに対応するコンポーネント（IDで状態を取得） */}
      {allFileIds.length > 0 && (
        <div>
          <h2 style={{ marginBottom: '15px' }}>処理中のファイル ({allFileIds.length}件)</h2>
          {allFileIds.map((fileId) => (
            <FileCard key={fileId} fileId={fileId} originalFile={fileMap.get(fileId)} />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * メインコンポーネント
 */
export default function TestWorkerPage() {
  return (
    <FileProcessingProvider>
      <div style={{ padding: '20px', maxWidth: '800px', margin: '0 auto' }}>
        <h1>ファイル処理テスト（ID分離方式）</h1>
        <div style={{ marginBottom: '20px', padding: '15px', backgroundColor: '#e3f2fd', borderRadius: '8px' }}>
          <h2 style={{ marginTop: 0, fontSize: '18px' }}>使い方</h2>
          <ul style={{ margin: '10px 0', paddingLeft: '20px' }}>
            <li>ファイルを選択すると、自動的にIDが割り当てられて処理が開始されます</li>
            <li>各ファイルは独立したコンポーネントで表示され、IDで状態を管理します</li>
            <li>完了したものから順に結果が表示されます</li>
            <li>メインスレッドはブロックされません</li>
          </ul>
        </div>
        <FileProcessingForm />
      </div>
    </FileProcessingProvider>
  )
}
