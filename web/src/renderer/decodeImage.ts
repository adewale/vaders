async function decode(url: string, crossOrigin: string | null) {
  const image = new Image()
  image.crossOrigin = crossOrigin
  image.src = url
  await image.decode()
  return image
}

/** An image, ready to draw. */
export async function decodeImage(url: string): Promise<HTMLImageElement> {
  // Every server is a stranger to a sandboxed page, which may read the pixels only with permission.
  // Without it, the image can still be drawn.
  if (globalThis.origin === 'null') {
    try {
      return await decode(url, 'anonymous')
    } catch {}
  }
  return decode(url, null)
}
