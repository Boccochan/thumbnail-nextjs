import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { level, message, data } = body

    // ターミナルにログ出力
    const timestamp = new Date().toISOString()
    const logMessage = `[${timestamp}] [${level}] ${message}`
    
    if (level === 'error') {
      console.error(logMessage, data ? JSON.stringify(data, null, 2) : '')
    } else if (level === 'warn') {
      console.warn(logMessage, data ? JSON.stringify(data, null, 2) : '')
    } else {
      console.log(logMessage, data ? JSON.stringify(data, null, 2) : '')
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[API Log] エラー:', error)
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 })
  }
}

