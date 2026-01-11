import SparkMD5 from 'spark-md5'

/**
 * ファイルのMD5ハッシュを生成
 */
export const generateFileHash = async (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const blobSlice = File.prototype.slice || (File.prototype as any).webkitSlice || (File.prototype as any).mozSlice
    const chunkSize = 2097152 // 2MB chunks
    const chunks = Math.ceil(file.size / chunkSize)
    let currentChunk = 0
    const spark = new SparkMD5.ArrayBuffer()
    const fileReader = new FileReader()

    fileReader.onload = function (e: ProgressEvent<FileReader>) {
      if (!e.target?.result) {
        reject(new Error('Failed to read file chunk'))
        return
      }

      spark.append(e.target.result as ArrayBuffer)
      currentChunk++

      if (currentChunk < chunks) {
        loadNext()
      } else {
        const hash = spark.end()
        resolve(hash)
      }
    }

    fileReader.onerror = function () {
      reject(new Error('FileReader error'))
    }

    const loadNext = () => {
      const start = currentChunk * chunkSize
      const end = start + chunkSize >= file.size ? file.size : start + chunkSize
      fileReader.readAsArrayBuffer(blobSlice.call(file, start, end))
    }

    loadNext()
  })
}

