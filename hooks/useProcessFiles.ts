import { useCallback } from 'react'
import { useFileProcessingContext } from '@/contexts/FileProcessingContext'
import type { ProcessableFile } from '@/types/file-processing'

/**
 * ファイル処理を開始するHook
 */
export function useProcessFiles() {
  const { processFiles, isWorkerSupported } = useFileProcessingContext()

  const process = useCallback(
    async (files: ProcessableFile[]): Promise<string[]> => {
      if (!isWorkerSupported) {
        throw new Error('Web Worker is not supported on this device')
      }
      return await processFiles(files)
    },
    [processFiles, isWorkerSupported]
  )

  return {
    processFiles: process,
    isWorkerSupported,
  }
}

