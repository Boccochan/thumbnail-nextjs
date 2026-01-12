'use client'

import { useEffect } from 'react'

/**
 * グローバルエラーハンドラーコンポーネント
 * 未処理のPromise rejectionとエラーをキャッチして、ページのリロードを防ぐ
 */
export function GlobalErrorHandler({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // 未処理のPromise rejectionをキャッチ
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      console.error('[GlobalErrorHandler] Unhandled promise rejection:', event.reason)
      console.error('[GlobalErrorHandler] Promise rejection stack:', event.reason?.stack)
      
      // エラーをキャッチして、デフォルトの動作（ページリロードなど）を防ぐ
      event.preventDefault()
      
      // エラーの詳細をログに記録
      const errorInfo = {
        message: event.reason instanceof Error ? event.reason.message : String(event.reason),
        stack: event.reason instanceof Error ? event.reason.stack : undefined,
        timestamp: new Date().toISOString(),
      }
      console.error('[GlobalErrorHandler] Error details:', errorInfo)
      
      // エラーを再throwしない（Safariの自動リロードを防ぐ）
    }

    // グローバルエラーをキャッチ
    const handleError = (event: ErrorEvent) => {
      console.error('[GlobalErrorHandler] Global error:', event.error)
      console.error('[GlobalErrorHandler] Error message:', event.message)
      console.error('[GlobalErrorHandler] Error filename:', event.filename)
      console.error('[GlobalErrorHandler] Error lineno:', event.lineno)
      console.error('[GlobalErrorHandler] Error colno:', event.colno)
      
      // エラーをキャッチ（ただし、エラーログは記録する）
      // デフォルトの動作を防ぐ場合は event.preventDefault() を使用
      // ただし、これは全てのエラーを抑制するので注意が必要
    }

    // イベントリスナーを登録（capture phaseで登録して確実にキャッチ）
    window.addEventListener('unhandledrejection', handleUnhandledRejection, { capture: true })
    window.addEventListener('error', handleError, { capture: true })

    return () => {
      window.removeEventListener('unhandledrejection', handleUnhandledRejection, { capture: true })
      window.removeEventListener('error', handleError, { capture: true })
    }
  }, [])

  return <>{children}</>
}

