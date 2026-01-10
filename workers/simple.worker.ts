import * as Comlink from 'comlink'

// Worker内で実行される関数
async function processMessage(message: string): Promise<{
  original: string
  processed: string
  timestamp: string
}> {
  // バックグラウンドで少し処理をシミュレート
  await new Promise(resolve => setTimeout(resolve, 1000))
  
  return {
    original: message,
    processed: `処理済み: ${message}`,
    timestamp: new Date().toISOString()
  }
}

async function calculateSum(numbers: number[]): Promise<number> {
  // 重い計算をシミュレート
  await new Promise(resolve => setTimeout(resolve, 500))
  return numbers.reduce((a, b) => a + b, 0)
}

// Worker内で配列を生成して計算（メインスレッドをブロックしない）
async function calculateSumInRange(max: number): Promise<{
  sum: number
  processingTime: number
}> {
  const startTime = performance.now()
  
  // Worker内で配列を生成（メインスレッドをブロックしない）
  const numbers = Array.from({ length: max }, (_, i) => i + 1)
  
  // 重い計算をシミュレート（yieldして他の処理を可能にする）
  await new Promise(resolve => setTimeout(resolve, 100))
  
  // 計算実行
  const sum = numbers.reduce((a, b) => a + b, 0)
  
  const processingTime = performance.now() - startTime
  
  return {
    sum,
    processingTime
  }
}

// ComlinkでWorkerを公開
Comlink.expose({
  processMessage,
  calculateSum,
  calculateSumInRange,
})

