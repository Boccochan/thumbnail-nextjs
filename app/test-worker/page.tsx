'use client'

import { useState } from 'react'
import { FileProcessingProvider, useFileProcessingContext } from '@/contexts/FileProcessingContext'
import { useProcessFiles } from '@/hooks/useProcessFiles'
import { useFileStatus } from '@/hooks/useFileStatus'
import type { FileId, ProcessableFile } from '@/types/file-processing'

/**
 * ファイルカードコンポーネント（IDで状態を取得）
 */
function FileCard({ fileId }: { fileId: FileId }) {
  const { state, status, result, error, isProcessing, isCompleted, hasError } = useFileStatus(fileId)

  if (!state) {
    return (
      <div style={{ padding: '15px', border: '1px solid #ddd', borderRadius: '8px', marginBottom: '10px' }}>
        ファイルが見つかりません (ID: {fileId})
      </div>
    )
  }

  return (
    <div style={{ padding: '15px', border: '1px solid #ddd', borderRadius: '8px', marginBottom: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div>
          <strong>{state.fileName}</strong>
          <div style={{ fontSize: '12px', color: '#666', marginTop: '4px' }}>
            ID: {fileId}
          </div>
        </div>
        <div>
          {isProcessing && <span style={{ color: '#ff9800' }}>⏳ 処理中...</span>}
          {isCompleted && <span style={{ color: '#4caf50' }}>✅ 完了</span>}
          {hasError && <span style={{ color: '#f44336' }}>❌ エラー</span>}
          {status === 'idle' && <span>待機中</span>}
        </div>
      </div>

      {result && (
        <div style={{ marginTop: '10px', padding: '10px', backgroundColor: '#e8f5e9', borderRadius: '4px' }}>
          <div><strong>処理完了:</strong> {result.name}</div>
          <div style={{ fontSize: '12px', color: '#666', marginTop: '5px' }}>
            {(result.size / 1024).toFixed(2)}KB - {result.type || '不明'}
          </div>
        </div>
      )}

      {error && (
        <div style={{ marginTop: '10px', padding: '10px', backgroundColor: '#ffebee', borderRadius: '4px', color: '#f44336' }}>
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
  const [fileIds, setFileIds] = useState<FileId[]>([])
  const { processFiles, isWorkerSupported } = useProcessFiles()
  const { getAllStates, clear } = useFileProcessingContext()

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    try {
      if (!isWorkerSupported) {
        throw new Error('Web Worker is not supported on this device')
      }

      // File配列をProcessableFileとして扱う
      const processableFiles: ProcessableFile[] = Array.from(files)
      
      // 処理開始（IDの配列を返す）
      const ids = await processFiles(processableFiles)
      setFileIds((prev) => [...prev, ...ids])
    } catch (error) {
      alert(`エラー: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // 全状態からIDリストを取得
  const allFileIds = Array.from(getAllStates().keys())

  return (
    <div>
      <div style={{ marginBottom: '20px' }}>
        <input
          type="file"
          multiple
          onChange={handleFileSelect}
          disabled={!isWorkerSupported}
          style={{ padding: '10px', fontSize: '16px', width: '100%', marginBottom: '10px' }}
        />
        <p style={{ fontSize: '12px', color: '#666' }}>
          複数のファイルを選択して、バックグラウンドで処理されます。完了したものから順に結果が表示されます。
        </p>
      </div>

      {!isWorkerSupported && (
        <div style={{ padding: '15px', backgroundColor: '#ffebee', borderRadius: '8px', color: '#f44336', marginBottom: '20px' }}>
          ⚠️ Web Worker is not supported on this device
        </div>
      )}

      {allFileIds.length > 0 && (
        <div style={{ marginBottom: '20px' }}>
          <button
            onClick={clear}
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
            <FileCard key={fileId} fileId={fileId} />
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
