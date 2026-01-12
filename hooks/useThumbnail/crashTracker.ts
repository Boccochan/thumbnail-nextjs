/**
 * クラッシュ情報の管理と追跡
 */

// ============================================================================
// 型定義
// ============================================================================

export interface CrashedFileInfo {
  timestamp: number
  hash: string
  fileName: string
}

// ============================================================================
// 定数
// ============================================================================

const STORAGE_KEY = 'mobileCrashedFiles'
const EXPIRATION_DAYS = 30

// ============================================================================
// localStorage操作（低レベルAPI）
// ============================================================================

/**
 * クラッシュ情報を取得
 */
export const getCrashedFiles = (): CrashedFileInfo[] => {
    if (typeof window === 'undefined') {
        return []
    }

    try {
        const stored = localStorage.getItem(STORAGE_KEY)
        if (!stored) {
        return []
        }

        return JSON.parse(stored) as CrashedFileInfo[]
    } catch (error) {
        return []
    }
}

/**
 * localStorageエラーの種類を判定
 */
const isQuotaExceededError = (error: unknown): boolean => {
  return (
    error instanceof DOMException &&
    (error.name === 'QuotaExceededError' || error.code === 22)
  )
}

const clearOldCrashedInfo = (key: string, value: string) => {
  try {
    const oldFiles = getCrashedFiles()
    // 最も古い50%を削除
    const sorted = oldFiles.sort((a, b) => a.timestamp - b.timestamp)
    const toKeep = sorted.slice(Math.floor(sorted.length / 2))

    // パースに失敗するのはバグ以外にありえないのでチェックしない。
    const newFilesToAdd: CrashedFileInfo[] = JSON.parse(value) as CrashedFileInfo[]
    // 重複を避けてマージ
    const existingHashes = new Set(toKeep.map(f => f.hash))
    const mergedFiles = [
        ...toKeep,
        ...newFilesToAdd.filter((f: CrashedFileInfo) => !existingHashes.has(f.hash))
    ]
    
    // マージしたデータを保存。ここでもクォータエラーが発生する可能性もあるが、
    // 可能性が低いのと、そこまで完璧なハンドリングする価値がないため対応しない。
    localStorage.setItem(key, JSON.stringify(mergedFiles))
    return true
  } catch (retryError) {
    return false
  }
}

/**
 * localStorageへの安全な保存（エラーハンドリング付き）
 */
const safeSetItem = (key: string, value: string): boolean => {
  if (typeof window === 'undefined') {
    return false
  }

  try {
    localStorage.setItem(key, value)
    return true
  } catch (error) {
    if (isQuotaExceededError(error)) {
        return clearOldCrashedInfo(key, value)
    }
    return false
  }
}

/**
 * localStorageに保存
 */
const setCrashedFiles = (files: CrashedFileInfo[]): void => {
  const json = JSON.stringify(files)
  safeSetItem(STORAGE_KEY, json)
}

/**
 * クラッシュ情報を追加
 */
const addCrashedFile = (info: CrashedFileInfo): void => {
  if (typeof window === 'undefined') {
    return
  }

  const files = getCrashedFiles()
  // 既存のハッシュがあれば更新、なければ追加
  const existingIndex = files.findIndex((f) => f.hash === info.hash)
  if (existingIndex >= 0) {
    files[existingIndex] = info
  } else {
    files.push(info)
  }

  setCrashedFiles(files)
}

/**
 * クラッシュ情報を削除
 */
export const removeCrashedFile = (hash: string): void => {
    if (typeof window === 'undefined') {
        return
    }
    const files = getCrashedFiles()
    const filtered = files.filter((f) => f.hash !== hash)
    setCrashedFiles(filtered)
}

/**
 * ハッシュ値でクラッシュ情報をチェック
 */
export const hasCrashedFile = (hash: string): boolean => {
  const files = getCrashedFiles()
  return files.some((f) => f.hash === hash)
}

/**
 * 30日以上経過したクラッシュ情報を削除
 */
export const cleanExpiredCrashedFiles = (): void => {
  if (typeof window === 'undefined') {
    return
  }

  const files = getCrashedFiles()
  const now = Date.now()
  const expirationMs = EXPIRATION_DAYS * 24 * 60 * 60 * 1000
  const validFiles = files.filter(
    (file) => now - file.timestamp < expirationMs
  )

  // 有効なものだけ保存し直す（古いものを削除）
  if (validFiles.length !== files.length) {
    setCrashedFiles(validFiles)
  }
}

// ============================================================================
// 処理フロー統合API（高レベルAPI）
// ============================================================================

/**
 * 処理開始前にクラッシュ情報を追加
 */
export const trackProcessingStart = async (
  hash: string,
  fileName: string,
): Promise<void> => {
  if (!hash) return
  
  const crashedInfo = {
    timestamp: Date.now(),
    hash,
    fileName,
  }
  
  addCrashedFile(crashedInfo)
}

/**
 * 処理成功後にクラッシュ情報を削除
 */
export const trackProcessingSuccess = async (
  hash: string,
  fileName: string,
): Promise<void> => {
  if (!hash) return
  
  removeCrashedFile(hash)
}

