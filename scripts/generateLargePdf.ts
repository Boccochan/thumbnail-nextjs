import * as pdfLib from 'pdf-lib'
import { createCanvas } from 'canvas'
import * as fs from 'fs'
import * as path from 'path'

/**
 * 現実的な証憑ファイル（レシート/請求書）を想定した20MBの1ページPDFを生成
 * 高解像度のスキャン画像を埋め込むことで、page.render()の処理時間を最大にする
 */
async function generateLargePdf() {
  const targetSizeMB = 20
  console.log(`📄 Generating ${targetSizeMB}MB PDF file for performance testing...`)

  const pdfDoc = await pdfLib.PDFDocument.create()

  // A4サイズ（595×842ポイント = 210×297mm）
  const page = pdfDoc.addPage([595, 842])

  // 高解像度のスキャン画像を生成（現実的な証憑ファイルを模倣）
  // 現実的なスキャン解像度: 300-600dpi
  // 20MBのPDFにするために、より高解像度で複雑な画像を生成
  // page.render()の処理時間を最大化するために、単一の高解像度画像を使用
  const width = 4200  // 約420dpi相当（現実的な高解像度スキャン）
  const height = 5940 // A4のアスペクト比を維持

  console.log(`🎨 Generating ${width}x${height} scan-like image...`)
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')

  // スキャン画像のような背景（白～グレー）
  const gradient = ctx.createLinearGradient(0, 0, width, height)
  gradient.addColorStop(0, '#ffffff')
  gradient.addColorStop(0.3, '#f5f5f5')
  gradient.addColorStop(0.7, '#e8e8e8')
  gradient.addColorStop(1, '#fafafa')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  // テキスト風のパターンを描画（レシート/請求書のような）
  ctx.fillStyle = '#000000'
  ctx.font = 'bold 120px Arial'
  ctx.fillText('INVOICE / RECEIPT', 200, 400)
  
  ctx.font = '80px Arial'
  ctx.fillText('Performance Test Document', 200, 600)
  ctx.fillText(`${width} × ${height} pixels`, 200, 750)

  // 細かい線やパターンを追加（ファイルサイズとレンダリング負荷を増やす）
  ctx.strokeStyle = '#333333'
  ctx.lineWidth = 1
  
  // 水平線（表のような）
  for (let i = 0; i < 50; i++) {
    const y = 1000 + i * 80
    ctx.beginPath()
    ctx.moveTo(150, y)
    ctx.lineTo(width - 150, y)
    ctx.stroke()
  }

  // 垂直線
  for (let i = 0; i < 8; i++) {
    const x = 150 + i * 500
    ctx.beginPath()
    ctx.moveTo(x, 1000)
    ctx.lineTo(x, height - 500)
    ctx.stroke()
  }

  // 細かいテキストパターン（データ密度を高める）
  ctx.font = '40px Arial'
  ctx.fillStyle = '#444444'
  for (let i = 0; i < 100; i++) {
    const y = 1200 + i * 35
    ctx.fillText(`Item ${i + 1}: Description of product or service`, 200, y)
    ctx.fillText(`¥${(Math.random() * 10000).toFixed(2)}`, width - 400, y)
  }

  // ランダムなノイズパターン（スキャン画像のような質感）
  ctx.fillStyle = '#cccccc'
  for (let i = 0; i < 50000; i++) {
    const x = Math.random() * width
    const y = Math.random() * height
    const size = Math.random() * 2
    ctx.fillRect(x, y, size, size)
  }

  // CanvasからPNGデータを取得
  // 現実的な証憑ファイルは適度に圧縮されているので、デフォルトの圧縮を使用
  const imageData = canvas.toBuffer('image/png')
  const imageSizeMB = imageData.length / 1024 / 1024
  console.log(`📸 Generated image: ${imageSizeMB.toFixed(2)}MB`)

  // PDFに画像を埋め込み
  const pngImage = await pdfDoc.embedPng(imageData)
  
  // 画像をページ全体に描画
  page.drawImage(pngImage, {
    x: 0,
    y: 0,
    width: page.getWidth(),
    height: page.getHeight(),
  })

  // メタデータを追加
  pdfDoc.setTitle('Performance Test PDF - 20MB')
  pdfDoc.setAuthor('Test Generator')
  pdfDoc.setSubject('Performance testing document')
  pdfDoc.setCreator('PDF Generator Script')

  // PDFを生成
  let pdfBytes = await pdfDoc.save()
  let currentSizeMB = pdfBytes.length / 1024 / 1024

  console.log(`📦 Initial PDF size: ${currentSizeMB.toFixed(2)}MB`)

  // 目標サイズに達するまで、追加の画像レイヤーを埋め込む
  // 現実的な証憑ファイルでは複数の画像やレイヤーが含まれる場合がある
  if (currentSizeMB < targetSizeMB) {
    console.log(`📈 Adding image layers to reach ${targetSizeMB}MB target...`)
    
    let iteration = 0
    const maxIterations = 20
    while (currentSizeMB < targetSizeMB && iteration < maxIterations) {
      iteration++
      const additionalPngImage = await pdfDoc.embedPng(imageData)
      // 透明なレイヤーとして追加（ファイルサイズを増やす）
      // PDF.jsの実装によっては、これも処理される可能性がある
      page.drawImage(additionalPngImage, {
        x: 0,
        y: 0,
        width: page.getWidth(),
        height: page.getHeight(),
        opacity: 0.01, // ほぼ透明だが、ファイルサイズは増える
      })
      
      pdfBytes = await pdfDoc.save()
      currentSizeMB = pdfBytes.length / 1024 / 1024
      
      if (iteration % 2 === 0) {
        console.log(`   Layer ${iteration}: ${currentSizeMB.toFixed(2)}MB`)
      }
    }
  }

  // ファイルに保存
  const outputPath = path.join(process.cwd(), 'test-pdf-20mb.pdf')
  fs.writeFileSync(outputPath, pdfBytes)

  console.log(`\n✅ PDF generated successfully!`)
  console.log(`📁 File: ${outputPath}`)
  console.log(`📊 File size: ${currentSizeMB.toFixed(2)}MB (${pdfBytes.length} bytes)`)
  console.log(`📄 Pages: 1`)
  console.log(`🎯 Image resolution: ${width}×${height} pixels`)
  console.log(`\n💡 This PDF is designed to test page.render() performance with:`)
  console.log(`   - High-resolution raster image (scan-like)`)
  console.log(`   - Complex graphics and text patterns`)
  console.log(`   - Realistic receipt/invoice format`)
}

// 実行
generateLargePdf().catch((error) => {
  console.error('❌ Error generating PDF:', error)
  process.exit(1)
})

