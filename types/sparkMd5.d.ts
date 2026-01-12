declare module 'spark-md5' {
  export class ArrayBuffer {
    append(chunk: string | globalThis.ArrayBuffer): void
    end(raw?: boolean): string
  }
  
  export default class SparkMD5 {
    static ArrayBuffer: typeof ArrayBuffer
    append(chunk: string | globalThis.ArrayBuffer): void
    end(raw?: boolean): string
  }
}

