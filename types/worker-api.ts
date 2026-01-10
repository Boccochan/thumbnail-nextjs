export interface WorkerApi {
  processMessage(message: string): Promise<{
    original: string
    processed: string
    timestamp: string
  }>
  calculateSum(numbers: number[]): Promise<number>
  calculateSumInRange(max: number): Promise<{
    sum: number
    processingTime: number
  }>
}

