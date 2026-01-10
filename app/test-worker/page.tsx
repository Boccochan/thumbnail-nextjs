'use client'

import { useState, useEffect, useRef } from 'react'
import * as Comlink from 'comlink'
import type { WorkerApi } from '@/types/worker-api'

export default function TestWorker() {
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [counter, setCounter] = useState(0)
  const [fps, setFps] = useState(0)
  const [blockTime, setBlockTime] = useState<number | null>(null)
  const [mainThreadResult, setMainThreadResult] = useState<string | null>(null)
  const [isMainThreadProcessing, setIsMainThreadProcessing] = useState(false)
  
  const workerRef = useRef<Comlink.Remote<WorkerApi> | null>(null)
  const workerInstance = useRef<Worker | null>(null)
  const animationFrameRef = useRef<number>()
  const lastFrameTimeRef = useRef<number>(performance.now())
  const frameCountRef = useRef(0)

  // Workerの初期化（useEffect内で実行 - SSR対応）
  useEffect(() => {
    // Workerインスタンスを作成
    workerInstance.current = new Worker(
      new URL('../../workers/simple.worker.ts', import.meta.url),
      { type: 'module' } // TypeScript/ES Modules対応
    )

    // ComlinkでWorkerをラップ
    workerRef.current = Comlink.wrap<WorkerApi>(workerInstance.current)

    // クリーンアップ関数：コンポーネントアンマウント時にWorkerを終了
    return () => {
      workerInstance.current?.terminate()
      console.log('Worker terminated')
    }
  }, []) // 空の依存配列でマウント時に1回だけ実行

  // リアルタイムカウンターとFPS監視（UI応答性の確認用）
  useEffect(() => {
    const animate = (currentTime: number) => {
      // カウンターを更新（処理中でも動き続けることを確認）
      setCounter(prev => prev + 1)

      // FPS計算（1秒ごと）
      frameCountRef.current++
      const deltaTime = currentTime - lastFrameTimeRef.current
      if (deltaTime >= 1000) {
        const currentFps = Math.round((frameCountRef.current * 1000) / deltaTime)
        setFps(currentFps)
        frameCountRef.current = 0
        lastFrameTimeRef.current = currentTime
      }

      animationFrameRef.current = requestAnimationFrame(animate)
    }

    animationFrameRef.current = requestAnimationFrame(animate)

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
      }
    }
  }, [])

  const handleSendMessage = async () => {
    if (!workerRef.current || !message) return

    setIsProcessing(true)
    setResult(null)

    try {
      // Worker内の関数を直接呼び出し（あたかもローカル関数のように！）
      const response = await workerRef.current.processMessage(message)
      setResult(JSON.stringify(response, null, 2))
    } catch (error) {
      setResult(`エラー: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setIsProcessing(false)
    }
  }

  const handleCalculate = async () => {
    if (!workerRef.current) return

    setIsProcessing(true)
    setResult(null)
    setBlockTime(null)

    try {
      // メインスレッドのブロックを検出するための変数
      let blockingDetected = false
      let maxBlockDuration = 0
      const blockCheckInterval = 16 // 16ms（60fpsの1フレーム）
      
      // メインスレッドがブロックされているかをチェック
      // setTimeoutが予定より大幅に遅延していれば、メインスレッドがブロックされている
      const checkBlocking = () => {
        const checkStart = performance.now()
        setTimeout(() => {
          const checkEnd = performance.now()
          const actualDelay = checkEnd - checkStart
          // 実際の遅延が予定より20ms以上大きければブロックされている
          if (actualDelay > blockCheckInterval + 20) {
            blockingDetected = true
            const blockDuration = actualDelay - blockCheckInterval
            maxBlockDuration = Math.max(maxBlockDuration, blockDuration)
          }
        }, blockCheckInterval)
      }
      
      // ブロック監視を開始
      const monitoringInterval = setInterval(checkBlocking, blockCheckInterval)
      
      // Worker呼び出し前の時間を記録
      const callStartTime = performance.now()
      
      // Worker側で配列生成と計算を実行
      // 数値のみを送信するため、メインスレッドでの配列作成・シリアライズが不要
      const result = await workerRef.current.calculateSumInRange(1000000)
      
      const callEndTime = performance.now()
      clearInterval(monitoringInterval)
      
      // 最後のチェック（Worker呼び出し完了後）
      await new Promise(resolve => {
        requestAnimationFrame(() => {
          const finalCheck = performance.now()
          const timeSinceCall = finalCheck - callEndTime
          // フレーム間隔が50ms以上であればブロックされていた
          if (timeSinceCall > 50) {
            blockingDetected = true
            maxBlockDuration = Math.max(maxBlockDuration, timeSinceCall - 16.67)
          }
          resolve(undefined)
        })
      })
      
      const totalTime = callEndTime - callStartTime
      const blockTime = blockingDetected ? maxBlockDuration : 0
      setBlockTime(blockTime)
      
      setResult(
        `計算結果: ${result.sum}\n` +
        `Worker処理時間: ${result.processingTime.toFixed(2)}ms\n` +
        `総処理時間（非同期待機を含む）: ${totalTime.toFixed(2)}ms\n` +
        `メインスレッドブロック: ${blockTime.toFixed(2)}ms\n` +
        `${blockTime < 16 ? '✅ メインスレッドはブロックされていません（Workerが正常に動作）' : '⚠️ メインスレッドが一部ブロックされました（配列作成やシリアライズの影響）'}`
      )
      
    } catch (error) {
      setResult(`エラー: ${error instanceof Error ? error.message : String(error)}`)
      setBlockTime(null)
    } finally {
      setIsProcessing(false)
    }
  }

  // メインスレッドで重い処理を実行（比較用 - これでUIが固まることを確認）
  const handleMainThreadCalculate = () => {
    setIsMainThreadProcessing(true)
    setMainThreadResult(null)
    setBlockTime(null)

    // Performance APIでブロック時間を測定
    const startTime = performance.now()

    // メインスレッドで同様の重い計算を実行（UIが固まる）
    const numbers = Array.from({ length: 1000000 }, (_, i) => i + 1)
    const sum = numbers.reduce((a, b) => a + b, 0)
    
    // さらに重い処理を追加してブロックを明確にする
    for (let i = 0; i < 10000000; i++) {
      Math.sqrt(i)
    }

    const endTime = performance.now()
    const blockTime = endTime - startTime
    setBlockTime(blockTime)

    setMainThreadResult(`計算結果: ${sum}\nメインスレッドブロック時間: ${blockTime.toFixed(2)}ms\n⚠️ UIが固まりました（FPSが低下したことを確認）`)
    setIsMainThreadProcessing(false)
  }

  return (
    <div style={{ padding: '20px', maxWidth: '800px', margin: '0 auto' }}>
      <h1>Comlink Worker テスト (Next.js 15 + TypeScript)</h1>
      
      {/* UI応答性の確認用：リアルタイムカウンターとFPS表示 */}
      <div
        style={{
          padding: '15px',
          backgroundColor: '#e3f2fd',
          borderRadius: '8px',
          marginBottom: '20px',
          border: '2px solid #2196f3'
        }}
      >
        <h2 style={{ marginTop: 0, fontSize: '18px', color: '#1976d2' }}>
          📊 UI応答性モニター
        </h2>
        <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
          <div>
            <strong>リアルタイムカウンター:</strong>{' '}
            <span
              style={{
                fontSize: '24px',
                fontWeight: 'bold',
                color: '#1976d2',
                fontFamily: 'monospace'
              }}
            >
              {counter}
            </span>
            <p style={{ fontSize: '12px', color: '#666', margin: '5px 0 0 0' }}>
              （処理中でも動き続ける = メインスレッドがブロックされていない証拠）
            </p>
          </div>
          <div>
            <strong>FPS:</strong>{' '}
            <span
              style={{
                fontSize: '24px',
                fontWeight: 'bold',
                color: fps >= 55 ? '#4caf50' : fps >= 30 ? '#ff9800' : '#f44336',
                fontFamily: 'monospace'
              }}
            >
              {fps}
            </span>
            <p style={{ fontSize: '12px', color: '#666', margin: '5px 0 0 0' }}>
              （60fps = 正常、30fps以下 = ブロック中）
            </p>
          </div>
        </div>
      </div>

      {/* メインスレッドブロック時間表示 */}
      {blockTime !== null && (
        <div
          style={{
            padding: '15px',
            backgroundColor: blockTime < 100 ? '#e8f5e9' : '#ffebee',
            borderRadius: '8px',
            marginBottom: '20px',
            border: `2px solid ${blockTime < 100 ? '#4caf50' : '#f44336'}`
          }}
        >
          <strong>
            {blockTime < 100 ? '✅' : '⚠️'} メインスレッドブロック時間:
          </strong>{' '}
          <span
            style={{
              fontSize: '20px',
              fontWeight: 'bold',
              color: blockTime < 100 ? '#4caf50' : '#f44336',
              fontFamily: 'monospace'
            }}
          >
            {blockTime.toFixed(2)}ms
          </span>
          {blockTime >= 100 && (
            <p style={{ margin: '5px 0 0 0', color: '#d32f2f' }}>
              ⚠️ 100ms以上のブロックはUIのフリーズを引き起こします（60fps維持には16ms以下が必要）
            </p>
          )}
        </div>
      )}

      <div style={{ marginBottom: '20px' }}>
        <input
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="メッセージを入力"
          style={{
            padding: '10px',
            fontSize: '16px',
            width: '100%',
            marginBottom: '10px'
          }}
        />
        <button
          onClick={handleSendMessage}
          disabled={!workerRef.current || isProcessing || !message}
          style={{
            padding: '10px 20px',
            fontSize: '16px',
            backgroundColor: '#0070f3',
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: workerRef.current && !isProcessing && message ? 'pointer' : 'not-allowed',
            opacity: workerRef.current && !isProcessing && message ? 1 : 0.6
          }}
        >
          {isProcessing ? '処理中...' : 'メッセージを送信'}
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '20px',
          marginBottom: '20px'
        }}
      >
        {/* Workerで実行（バックグラウンド） */}
        <div
          style={{
            padding: '15px',
            backgroundColor: '#f5f5f5',
            borderRadius: '8px',
            border: '2px solid #4caf50'
          }}
        >
          <h3 style={{ marginTop: 0, color: '#4caf50' }}>
            ✅ Workerで実行（バックグラウンド）
          </h3>
          <p style={{ fontSize: '12px', color: '#666', marginBottom: '10px' }}>
            メインスレッドをブロックしない
          </p>
          <button
            onClick={handleCalculate}
            disabled={!workerRef.current || isProcessing || isMainThreadProcessing}
            style={{
              width: '100%',
              padding: '10px 20px',
              fontSize: '16px',
              backgroundColor: '#28a745',
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor:
                workerRef.current && !isProcessing && !isMainThreadProcessing
                  ? 'pointer'
                  : 'not-allowed',
              opacity:
                workerRef.current && !isProcessing && !isMainThreadProcessing ? 1 : 0.6
            }}
          >
            {isProcessing ? '計算中...' : '重い計算を実行（Worker）'}
          </button>
        </div>

        {/* メインスレッドで実行（比較用） */}
        <div
          style={{
            padding: '15px',
            backgroundColor: '#f5f5f5',
            borderRadius: '8px',
            border: '2px solid #f44336'
          }}
        >
          <h3 style={{ marginTop: 0, color: '#f44336' }}>
            ⚠️ メインスレッドで実行（比較用）
          </h3>
          <p style={{ fontSize: '12px', color: '#666', marginBottom: '10px' }}>
            メインスレッドをブロック → UIが固まる
          </p>
          <button
            onClick={handleMainThreadCalculate}
            disabled={isProcessing || isMainThreadProcessing}
            style={{
              width: '100%',
              padding: '10px 20px',
              fontSize: '16px',
              backgroundColor: '#f44336',
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: !isProcessing && !isMainThreadProcessing ? 'pointer' : 'not-allowed',
              opacity: !isProcessing && !isMainThreadProcessing ? 1 : 0.6
            }}
          >
            {isMainThreadProcessing ? '計算中（UI固まる）...' : '重い計算を実行（メインスレッド）'}
          </button>
        </div>
      </div>

      {result && (
        <div
          style={{
            padding: '15px',
            backgroundColor: '#e8f5e9',
            borderRadius: '6px',
            marginTop: '20px',
            whiteSpace: 'pre-wrap',
            fontFamily: 'monospace',
            fontSize: '14px',
            border: '2px solid #4caf50'
          }}
        >
          <strong>✅ Worker実行結果:</strong>
          <br />
          {result}
        </div>
      )}

      {mainThreadResult && (
        <div
          style={{
            padding: '15px',
            backgroundColor: '#ffebee',
            borderRadius: '6px',
            marginTop: '20px',
            whiteSpace: 'pre-wrap',
            fontFamily: 'monospace',
            fontSize: '14px',
            border: '2px solid #f44336'
          }}
        >
          <strong>⚠️ メインスレッド実行結果:</strong>
          <br />
          {mainThreadResult}
        </div>
      )}

      <div
        style={{
          marginTop: '30px',
          padding: '15px',
          backgroundColor: '#fff3e0',
          borderRadius: '8px',
          border: '1px solid #ff9800'
        }}
      >
        <h3 style={{ marginTop: 0, color: '#e65100' }}>📝 確認ポイント</h3>
        <ul style={{ fontSize: '14px', color: '#666', lineHeight: '1.8' }}>
          <li>
            <strong>リアルタイムカウンター:</strong>{' '}
            処理中でも数値が増え続ければ、メインスレッドがブロックされていない証拠
          </li>
          <li>
            <strong>FPS:</strong> Worker実行時は60fps前後を維持、メインスレッド実行時は大幅に低下
          </li>
          <li>
            <strong>メインスレッドブロック時間:</strong> Worker実行時はほぼ0ms、メインスレッド実行時は数百ms以上
          </li>
          <li>
            <strong>視覚的確認:</strong>{' '}
            メインスレッド実行ボタンを押すと、カウンターやFPSが停止/低下することを確認
          </li>
        </ul>
      </div>

      <div style={{ marginTop: '20px', fontSize: '14px', color: '#666' }}>
        <p>✅ Workerは<code>workers/</code>ディレクトリにTypeScriptファイルとして配置</p>
        <p>✅ <code>useEffect</code>内で初期化（SSR対応）</p>
        <p>✅ Comlinkにより、Worker関数をローカル関数のように呼び出し可能</p>
        <p>✅ 処理中でもUIが固まることはありません</p>
      </div>
    </div>
  )
}

