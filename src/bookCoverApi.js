const pendingRequests = new Map()

export function getCoverIsbn(coverUrl) {
  try {
    const url = new URL(coverUrl)
    if (url.hostname !== 'covers.openlibrary.org' || !['http:', 'https:'].includes(url.protocol)) return null
    const match = url.pathname.match(/^\/b\/isbn\/([\dXx-]+)-[SML]\.jpg$/)
    const isbn = match?.[1].replaceAll('-', '').toUpperCase()
    return /^(?:\d{13}|\d{9}[\dX])$/.test(isbn) ? isbn : null
  } catch {
    return null
  }
}

export function getGoogleBookCover(isbn) {
  if (pendingRequests.has(isbn)) return pendingRequests.get(isbn)
  const request = (async () => {
    const response = await fetch(`/api/book-covers/${encodeURIComponent(isbn)}`)
    if (!response.ok) throw new Error('Cover lookup failed')
    return response.json()
  })().finally(() => pendingRequests.delete(isbn))
  pendingRequests.set(isbn, request)
  return request
}
