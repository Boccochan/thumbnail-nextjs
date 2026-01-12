import SparkMD5 from 'spark-md5'
import { ERROR_MESSAGES, NUMERIC_CONSTANTS } from '@/hooks/useThumbnail/common'

/**
 * ファイルのMD5ハッシュを生成
 */
export const generateFileHash = async (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const blobSlice = File.prototype.slice || (File.prototype as any).webkitSlice || (File.prototype as any).mozSlice
    const chunkSize = NUMERIC_CONSTANTS.FILE_HASH_CHUNK_SIZE
    const chunks = Math.ceil(file.size / chunkSize)
    let currentChunk = 0
    const spark = new SparkMD5.ArrayBuffer()
    const fileReader = new FileReader()

    fileReader.onload = function (e: ProgressEvent<FileReader>) {
      if (!e.target?.result) {
        reject(new Error(ERROR_MESSAGES.FAILED_TO_READ_FILE_CHUNK))
        return
      }

      spark.append(e.target.result as globalThis.ArrayBuffer)
      currentChunk++

      if (currentChunk < chunks) {
        loadNext()
      } else {
        const hash = spark.end()
        resolve(hash)
      }
    }

    fileReader.onerror = function () {
      reject(new Error(ERROR_MESSAGES.FILE_READER_ERROR))
    }

    const loadNext = () => {
      const start = currentChunk * chunkSize
      const end = start + chunkSize >= file.size ? file.size : start + chunkSize
      fileReader.readAsArrayBuffer(blobSlice.call(file, start, end))
    }

    loadNext()
  })
}

