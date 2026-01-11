'use client'

import React, { Component, ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallback?: ReactNode
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void
}

interface State {
  hasError: boolean
  error: Error | null
}

/**
 * エラーバウンダリーコンポーネント
 * サブツリー内で発生したエラーをキャッチして、フォールバックUIを表示
 */
export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = {
      hasError: false,
      error: null,
    }
  }

  static getDerivedStateFromError(error: Error): State {
    // 次のレンダリングでフォールバックUIを表示するためにstateを更新
    return {
      hasError: true,
      error,
    }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // エラーをログに記録
    console.error('ErrorBoundary caught an error:', error, errorInfo)
    
    // オプションのエラーハンドラーを呼び出し
    if (this.props.onError) {
      this.props.onError(error, errorInfo)
    }
  }

  render() {
    if (this.state.hasError) {
      // カスタムフォールバックUIがあればそれを使用、なければデフォルト
      if (this.props.fallback) {
        return this.props.fallback
      }
      
      // デフォルトのエラー表示
      return (
        <div style={{ padding: '20px', textAlign: 'center', color: '#f00' }}>
          エラーが発生しました
        </div>
      )
    }

    return this.props.children
  }
}

