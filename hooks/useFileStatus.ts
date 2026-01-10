import { useMemo } from 'react'
import { useFileProcessingContext } from '@/contexts/FileProcessingContext'
import type { FileId, FileProcessingState, ProcessedFile } from '@/types/file-processing'

/**
 * 特定IDのファイル処理状態を取得するHook
 * 各コンポーネントで使用
 */
export function useFileStatus<TResult extends File = ProcessedFile>(
  fileId: FileId | null | undefined
): {
  state: FileProcessingState<TResult> | null
  status: 'idle' | 'processing' | 'completed' | 'error'
  result: TResult | null
  thumbnail: string | null
  error: string | null
  isProcessing: boolean
  isCompleted: boolean
  hasError: boolean
} {
  const { getAllStates } = useFileProcessingContext()

  // getAllStates()を直接呼び出して、states mapの変更を追跡
  // getAllStatesの参照が変わることで、useMemoが再計算される
  const states = getAllStates()

  const state = useMemo(() => {
    if (!fileId) return null
    return (states.get(fileId) as FileProcessingState<TResult> | undefined) || null
  }, [fileId, states])

  return useMemo(() => {
    if (!state) {
      return {
        state: null,
        status: 'idle' as const,
        result: null,
        thumbnail: null,
        error: null,
        isProcessing: false,
        isCompleted: false,
        hasError: false,
      }
    }

    return {
      state,
      status: state.status,
      result: (state.result as TResult) || null,
      thumbnail: state.thumbnail || null,
      error: state.error || null,
      isProcessing: state.status === 'processing',
      isCompleted: state.status === 'completed',
      hasError: state.status === 'error',
    }
  }, [state])
}

