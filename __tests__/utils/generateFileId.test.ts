import { describe, it, expect } from 'vitest'
import { generateFileId } from '@/contexts/FileProcessingContext'

describe('generateFileId', () => {
  it('一意のIDを生成する', () => {
    const id1 = generateFileId(0)
    const id2 = generateFileId(1)

    expect(id1).toBeDefined()
    expect(id2).toBeDefined()
    expect(id1).not.toBe(id2)
    expect(typeof id1).toBe('string')
    expect(typeof id2).toBe('string')
  })

  it('同じインデックスでも異なるIDを生成する（時刻ベース）', async () => {
    const id1 = generateFileId(0)
    
    // 少し待機してから再度生成
    await new Promise(resolve => setTimeout(resolve, 10))
    const id2 = generateFileId(0)

    expect(id1).not.toBe(id2)
  })

  it('IDが期待される形式である', () => {
    const id = generateFileId(5)
    expect(id).toMatch(/^file-\d+-\d+-[a-z0-9]+$/)
  })
})

