import { afterEach, expect, test, vi } from 'vitest'
import { getCoverIsbn, getGoogleBookCover } from './bookCoverApi'

afterEach(() => { vi.unstubAllGlobals() })

test.each([
  ['https://covers.openlibrary.org/b/isbn/9784103549512-S.jpg?default=false', '9784103549512'],
  ['https://covers.openlibrary.org/b/isbn/978-4-10-354951-2-M.jpg', '9784103549512'],
  ['https://covers.openlibrary.org/b/isbn/477414587x-L.jpg', '477414587X'],
  [null, null], ['not a url', null],
  ['https://example.com/b/isbn/9784103549512-S.jpg', null],
  ['https://covers.openlibrary.org/b/id/123-S.jpg', null],
  ['https://covers.openlibrary.org/b/isbn/123-S.jpg', null],
])('既存の書影URL %sからISBNを取り出す（推測はしない）', (url, expected) => {
  expect(getCoverIsbn(url)).toBe(expected)
})

test('同じISBNへの同時要求をまとめ、完了後の再要求は新しく送れる', async () => {
  let resolve
  const fetchMock = vi.fn().mockImplementationOnce(() => new Promise((done) => { resolve = done }))
  vi.stubGlobal('fetch', fetchMock)
  const first = getGoogleBookCover('9784103549512')
  const second = getGoogleBookCover('9784103549512')
  expect(fetchMock).toHaveBeenCalledOnce()
  resolve({ ok: true, json: async () => ({ coverUrl: null, infoUrl: null }) })
  expect(await first).toEqual(await second)
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ coverUrl: null, infoUrl: null }) })
  await getGoogleBookCover('9784103549512')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(fetchMock).toHaveBeenLastCalledWith('/api/book-covers/9784103549512')
})

test('失敗した要求も残さず、再要求できる', async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 })
  vi.stubGlobal('fetch', fetchMock)
  await expect(getGoogleBookCover('9784103549512')).rejects.toThrow('Cover lookup failed')
  await expect(getGoogleBookCover('9784103549512')).rejects.toThrow('Cover lookup failed')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})
