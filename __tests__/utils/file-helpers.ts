/**
 * テスト用のFileオブジェクトを作成するヘルパー
 */
export function createMockFile(
  name: string = 'test.txt',
  content: string = 'test content',
  type: string = 'text/plain'
): File {
  const blob = new Blob([content], { type })
  return new File([blob], name, { type, lastModified: Date.now() })
}

/**
 * ProcessableFileのモック
 */
export function createMockProcessableFile(
  name: string = 'test.txt',
  content: string = 'test content',
  type: string = 'text/plain'
): File {
  return createMockFile(name, content, type)
}

