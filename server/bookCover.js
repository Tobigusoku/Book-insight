import { Router } from 'express'

function googleImageUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const googleHost = ['books.google.com', 'books.google.co.jp'].includes(url.hostname)
      || url.hostname.endsWith('.googleusercontent.com')
    if (!googleHost || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    if (url.searchParams.has('key') || url.searchParams.has('access_token')) return null
    url.protocol = 'https:'
    return url.href
  } catch {
    return null
  }
}

export function createBookCoverRouter({ apiKey = process.env.GOOGLE_BOOKS_API_KEY, fetchImpl = globalThis.fetch } = {}) {
  const router = Router()

  router.get('/:isbn', async (req, res) => {
    const isbn = req.params.isbn.toUpperCase()
    res.set('Cache-Control', 'no-store')
    if (!/^(?:\d{13}|\d{9}[\dX])$/.test(isbn)) {
      return res.status(400).json({ error: 'ISBN must be 10 or 13 characters' })
    }
    if (!apiKey?.trim()) {
      return res.status(503).json({ error: 'Google Books API key is not configured' })
    }

    // Only the server sends the API key; the browser sends an ISBN, not a URL.
    const url = new URL('https://www.googleapis.com/books/v1/volumes')
    url.searchParams.set('q', `isbn:${isbn}`)
    url.searchParams.set('maxResults', '5')
    url.searchParams.set('fields', 'items(id,volumeInfo(industryIdentifiers,imageLinks))')
    url.searchParams.set('key', apiKey.trim())

    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error('Google Books request failed')
      const data = await response.json()
      if (!data || typeof data !== 'object' || Array.isArray(data)
        || (data.items !== undefined && !Array.isArray(data.items))) {
        throw new Error('Invalid Google Books response')
      }

      for (const item of data.items || []) {
        const info = item?.volumeInfo
        const matchesIsbn = Array.isArray(info?.industryIdentifiers)
          && info.industryIdentifiers.some((identifier) => ['ISBN_10', 'ISBN_13'].includes(identifier?.type)
            && typeof identifier.identifier === 'string'
            && identifier.identifier.replaceAll('-', '').toUpperCase() === isbn)
        if (!matchesIsbn || typeof item.id !== 'string' || !item.id) continue
        const coverUrl = googleImageUrl(info.imageLinks?.thumbnail)
          || googleImageUrl(info.imageLinks?.smallThumbnail)
        if (!coverUrl) continue

        const infoUrl = new URL('https://books.google.com/books')
        infoUrl.searchParams.set('id', item.id)
        return res.json({ coverUrl, infoUrl: infoUrl.href })
      }
      return res.json({ coverUrl: null, infoUrl: null })
    } catch {
      // Upstream URLs and errors can contain the key, so do not forward or log them.
      return res.status(502).json({ error: 'Could not retrieve a Google Books cover' })
    }
  })

  return router
}
