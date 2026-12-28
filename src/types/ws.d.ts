declare module 'ws' {
  interface ClientOptions {
    headers?: Record<string, string>
    handshakeTimeout?: number
    maxPayload?: number
    perMessageDeflate?: boolean
  }
  export default class WebSocket {
    constructor(address: string, options?: ClientOptions)
    on(event: 'open', listener: () => void): this
    on(event: 'message', listener: (data: Buffer) => void): this
    on(event: 'error', listener: (error: Error) => void): this
    on(event: 'close', listener: (code: number, reason: Buffer) => void): this
    send(data: string): void
    close(): void
  }
}
