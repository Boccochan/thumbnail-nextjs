// Workerファイル (Comlinkを直接使わず、postMessageを使用)
// メッセージ形式でメインスレッドと通信

/**
 * 単一ファイルを処理
 */
async function processFileInternal(fileId, file) {
  const arrayBuffer = await file.arrayBuffer()
  
  // 処理をシミュレート（ファイルサイズに応じた処理時間）
  const processingTime = Math.min(arrayBuffer.byteLength / 1024 / 1024 * 200, 2000)
  await new Promise(resolve => setTimeout(resolve, processingTime))
  
  // 処理結果をFileオブジェクトとして返す
  const processedBlob = new Blob([arrayBuffer], { type: file.type })
  const processedFile = new File(
    [processedBlob],
    `processed_${file.name}`,
    { type: file.type, lastModified: Date.now() }
  )
  
  return processedFile
}

/**
 * Worker API実装
 */
async function processFile(fileId, file) {
  try {
    // 処理開始を通知
    self.postMessage({
      type: 'file-started',
      fileId,
      fileName: file.name,
    })
    
    // ファイル処理
    const processedFile = await processFileInternal(fileId, file)
    
    // FileオブジェクトはpostMessageで送信できないため、ArrayBufferに変換
    const arrayBuffer = await processedFile.arrayBuffer()
    const fileData = {
      name: processedFile.name,
      type: processedFile.type,
      lastModified: processedFile.lastModified,
      size: processedFile.size,
      data: arrayBuffer,
    }
    
    // 結果をメインスレッドに通知
    self.postMessage({
      type: 'file-completed',
      fileId,
      fileName: file.name,
      result: fileData,
    }, [arrayBuffer]) // Transferableオブジェクトとして転送
  } catch (error) {
    // エラーを通知
    self.postMessage({
      type: 'file-error',
      fileId,
      fileName: file.name,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

// メインスレッドからのメッセージを受信
self.addEventListener('message', async (event) => {
  const { type, fileId, file } = event.data
  if (type === 'processFile') {
    await processFile(fileId, file)
  }
})

