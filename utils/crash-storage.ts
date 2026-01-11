export interface CrashedFileInfo {
  timestamp: number
  hash: string
  fileName: string
}

const STORAGE_KEY = 'mobileCrashedFiles'
const EXPIRATION_DAYS = 30

/**
 * クラッシュ情報を取得（30日以上経過したものを自動削除）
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

    const files: CrashedFileInfo[] = JSON.parse(stored)
    
    // 30日以上経過したものをフィルタ
    const now = Date.now()
    const expirationMs = EXPIRATION_DAYS * 24 * 60 * 60 * 1000
    const validFiles = files.filter(
      (file) => now - file.timestamp < expirationMs
    )

    // 有効なものだけ保存し直す（古いものを削除）
    if (validFiles.length !== files.length) {
      setCrashedFiles(validFiles)
    }

    return validFiles
  } catch (error) {
    console.error('Failed to get crashed files:', error)
    return []
  }
}

/**
 * クラッシュ情報を追加
 */
export const addCrashedFile = (info: CrashedFileInfo): void => {
  if (typeof window === 'undefined') {
    return
  }

  try {
    const files = getCrashedFiles()
    // 既存のハッシュがあれば更新、なければ追加
    const existingIndex = files.findIndex((f) => f.hash === info.hash)
    if (existingIndex >= 0) {
      files[existingIndex] = info
    } else {
      files.push(info)
    }
    setCrashedFiles(files)
  } catch (error) {
    console.error('Failed to add crashed file:', error)
  }
}

/**
 * クラッシュ情報を削除
 */
export const removeCrashedFile = (hash: string): void => {
  if (typeof window === 'undefined') {
    return
  }

  try {
    const files = getCrashedFiles()
    const filtered = files.filter((f) => f.hash !== hash)
    setCrashedFiles(filtered)
  } catch (error) {
    console.error('Failed to remove crashed file:', error)
  }
}

/**
 * ハッシュ値でクラッシュ情報をチェック
 */
export const hasCrashedFile = (hash: string): boolean => {
  const files = getCrashedFiles()
  return files.some((f) => f.hash === hash)
}

/**
 * localStorageに保存
 */
const setCrashedFiles = (files: CrashedFileInfo[]): void => {
  if (typeof window === 'undefined') {
    return
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(files))
  } catch (error) {
    console.error('Failed to set crashed files:', error)
  }
}

