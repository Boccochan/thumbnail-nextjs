import type { Metadata } from 'next'
import './globals.css'
import { FileProcessingProvider } from '@/contexts/FileProcessingContext'
import { GlobalErrorHandler } from './error-handler'
import { ErrorBoundary } from '@/components/ErrorBoundary'

export const metadata: Metadata = {
  title: 'ファイルアップロード',
  description: 'モバイル画面でファイルアップロード',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="ja">
      <body>
        <GlobalErrorHandler>
          <ErrorBoundary
            fallback={
              <div style={{ padding: '20px', textAlign: 'center', color: '#f00' }}>
                エラーが発生しました。ページをリロードしてください。
              </div>
            }
          >
            <FileProcessingProvider>
              {children}
            </FileProcessingProvider>
          </ErrorBoundary>
        </GlobalErrorHandler>
      </body>
    </html>
  )
}


