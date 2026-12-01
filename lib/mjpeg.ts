type Bytes = Uint8Array<ArrayBufferLike>

const HEADER_END: Bytes = new Uint8Array([13, 10, 13, 10])

function concat(left: Bytes, right: Bytes): Bytes {
  const joined = new Uint8Array(left.length + right.length)
  joined.set(left, 0)
  joined.set(right, left.length)
  return joined
}

function findBytes(buffer: Bytes, needle: Bytes): number {
  outer: for (let index = 0; index <= buffer.length - needle.length; index += 1) {
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (buffer[index + offset] !== needle[offset]) continue outer
    }
    return index
  }
  return -1
}

/** Read a multipart MJPEG response. Each part may carry X-Timestamp in seconds. */
export async function readMjpeg(
  url: string,
  signal: AbortSignal,
  onFrame: (blob: Blob, timestamp: number | null) => void,
): Promise<void> {
  const response = await fetch(url, { signal, cache: "no-store" })
  if (!response.ok || !response.body) {
    throw new Error(response.ok ? "The video stream has no body." : `The video stream returned ${response.status}.`)
  }
  const reader = response.body.getReader()
  let buffer: Bytes = new Uint8Array(0)
  const decoder = new TextDecoder("latin1")

  while (!signal.aborted) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) buffer = concat(buffer, value)
    if (buffer.length > 8_000_000) buffer = buffer.slice(-2_000_000)

    for (;;) {
      const headerEnd = findBytes(buffer, HEADER_END)
      if (headerEnd < 0) break
      const header = decoder.decode(buffer.subarray(0, headerEnd))
      const lengthMatch = /Content-Length:\s*(\d+)/i.exec(header)
      if (!lengthMatch) {
        buffer = buffer.slice(headerEnd + 4)
        continue
      }
      const length = Number(lengthMatch[1])
      const start = headerEnd + 4
      if (buffer.length < start + length) break
      const bytes = buffer.slice(start, start + length)
      buffer = buffer.slice(start + length)
      const timeMatch = /X-Timestamp:\s*([0-9]+(?:\.[0-9]+)?)/i.exec(header)
      const timestamp = timeMatch ? Number(timeMatch[1]) : null
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      onFrame(new Blob([copy], { type: "image/jpeg" }), timestamp)
    }
  }
}
