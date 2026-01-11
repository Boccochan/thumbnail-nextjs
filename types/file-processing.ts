/**
 * ファイル処理の一意ID
 */
export type FileId = string

/**
 * Fileを継承した型のベース（ジェネリクスで拡張可能）
 */
export interface ProcessableFile extends File {
  // 必要に応じて追加のプロパティを定義可能
  // metadata?: Record<string, unknown>
}

