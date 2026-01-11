/**
 * パフォーマンス監視ユーティリティ（低スペックデバイス検証用）
 * 開発環境でのみ使用することを推奨
 */

interface PerformanceMetrics {
  startTime: number
  endTime?: number
  duration?: number
  memoryBefore?: number
  memoryAfter?: number
  memoryPeak?: number
  blockingTime?: number[]
}

const metrics: Map<string, PerformanceMetrics> = new Map()

/**
 * パフォーマンス計測を開始
 */
export function startPerformanceMeasure(name: string): void {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'production') {
    return
  }

  const metric: PerformanceMetrics = {
    startTime: performance.now(),
    memoryBefore: getMemoryUsage(),
    blockingTime: [],
  }
  metrics.set(name, metric)

  // メインスレッドブロック検出のため、定期的にチェック
  let lastCheck = performance.now()
  const checkInterval = setInterval(() => {
    const now = performance.now()
    const elapsed = now - lastCheck
    // 16ms（60fps）を超える場合はブロックとみなす
    if (elapsed > 16) {
      metric.blockingTime?.push(elapsed)
      console.warn(`[Performance] Blocking detected: ${elapsed.toFixed(2)}ms`, name)
    }
    lastCheck = now
  }, 10)

  // クリーンアップ用のタイマーを保存（1分後に自動クリーンアップ）
  setTimeout(() => {
    clearInterval(checkInterval)
  }, 60000)
}

/**
 * パフォーマンス計測を終了
 */
export function endPerformanceMeasure(name: string): PerformanceMetrics | null {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'production') {
    return null
  }

  const metric = metrics.get(name)
  if (!metric) {
    return null
  }

  metric.endTime = performance.now()
  metric.duration = metric.endTime - metric.startTime
  metric.memoryAfter = getMemoryUsage()
  metric.memoryPeak = metric.memoryAfter !== undefined && metric.memoryBefore !== undefined
    ? metric.memoryAfter - metric.memoryBefore
    : undefined

  // 結果をログ出力
  console.log(`[Performance] ${name}:`, {
    duration: `${metric.duration.toFixed(2)}ms`,
    memoryPeak: metric.memoryPeak ? `${(metric.memoryPeak / 1024 / 1024).toFixed(2)}MB` : 'N/A',
    blockingCount: metric.blockingTime?.length || 0,
    maxBlocking: metric.blockingTime?.length
      ? `${Math.max(...metric.blockingTime).toFixed(2)}ms`
      : 'N/A',
  })

  // 警告: 低スペックデバイスで問題となる値
  if (metric.duration > 2000) {
    console.warn(`[Performance Warning] ${name} took ${metric.duration.toFixed(2)}ms (>2s)`)
  }
  if (metric.memoryPeak && metric.memoryPeak > 100 * 1024 * 1024) {
    console.warn(
      `[Performance Warning] ${name} used ${(metric.memoryPeak / 1024 / 1024).toFixed(2)}MB (>100MB)`
    )
  }
  if (metric.blockingTime && metric.blockingTime.some((t) => t > 100)) {
    console.warn(`[Performance Warning] ${name} had blocking >100ms`)
  }

  metrics.delete(name)
  return metric
}

/**
 * メモリ使用量を取得（Chrome DevTools対応）
 */
function getMemoryUsage(): number | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }

  // @ts-ignore - performance.memoryはChrome固有
  if (performance.memory) {
    // @ts-ignore
    return performance.memory.usedJSHeapSize
  }

  return undefined
}

/**
 * 現在のメモリ使用状況を取得
 */
export function getCurrentMemoryUsage(): { used: string; total: string; limit: string } | null {
  if (typeof window === 'undefined') {
    return null
  }

  // @ts-ignore - performance.memoryはChrome固有
  if (performance.memory) {
    // @ts-ignore
    const memory = performance.memory
    return {
      used: `${(memory.usedJSHeapSize / 1024 / 1024).toFixed(2)}MB`,
      total: `${(memory.totalJSHeapSize / 1024 / 1024).toFixed(2)}MB`,
      limit: `${(memory.jsHeapSizeLimit / 1024 / 1024).toFixed(2)}MB`,
    }
  }

  return null
}

/**
 * メインスレッドブロックを検出（低スペックデバイス検証用）
 */
export function detectMainThreadBlocking(
  callback: () => void | Promise<void>
): Promise<number> {
  return new Promise(async (resolve) => {
    const start = performance.now()
    let maxBlocking = 0
    let lastCheck = start

    const checkInterval = setInterval(() => {
      const now = performance.now()
      const elapsed = now - lastCheck
      if (elapsed > maxBlocking) {
        maxBlocking = elapsed
      }
      lastCheck = now
    }, 1)

    try {
      await callback()
    } finally {
      clearInterval(checkInterval)
      const end = performance.now()
      resolve(Math.max(maxBlocking, end - start))
    }
  })
}


