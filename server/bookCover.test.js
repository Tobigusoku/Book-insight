// @vitest-environment node
import { once } from 'node:events'
import express from 'express'
import { afterEach, expect, test, vi } from 'vitest'
import { createBookCoverRouter } from './bookCover.js'

const isbn = '9784103549512'
let server

async function start(options) {
  server = express().use('/api/book-covers', createBookCoverRouter(options)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}/api/book-covers/`
}

const googleBook = (identifier = isbn, image = 'http://books.google.com/books/content?id=volume-1') => ({
  id: 'volume-1',
  volumeInfo: {
    industryIdentifiers: [{ type: 'ISBN_13', identifier }],
    imageLinks: { thumbnail: image },
  },
})

afterEach(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
})

test('ISBNを指定し、キーはサーバーからだけ送り、書影とGoogle Booksへのリンクを返す', async () => {
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [googleBook()] }) })
  const baseUrl = await start({ apiKey: 'server-only-test-key', fetchImpl })
  const response = await fetch(baseUrl + isbn)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    coverUrl: 'https://books.google.com/books/content?id=volume-1',
    infoUrl: 'https://books.google.com/books?id=volume-1',
  })
  expect(response.headers.get('cache-control')).toBe('no-store')
  const [url, options] = fetchImpl.mock.calls[0]
  expect(url.origin + url.pathname).toBe('https://www.googleapis.com/books/v1/volumes')
  expect(url.searchParams.get('q')).toBe(`isbn:${isbn}`)
  expect(url.searchParams.get('key')).toBe('server-only-test-key')
  expect(url.searchParams.get('maxResults')).toBe('5')
  expect(options.signal).toBeInstanceOf(AbortSignal)
})

test('先頭候補のISBNが違えば使わず、一致する候補の書影だけを使う', async () => {
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [googleBook('9784101269313'), { ...googleBook(), id: 'matched' }] }) })
  const baseUrl = await start({ apiKey: 'test-key', fetchImpl })
  const response = await fetch(baseUrl + isbn)
  expect((await response.json()).infoUrl).toBe('https://books.google.com/books?id=matched')
})

test.each([
  {}, { items: [] }, { items: [googleBook('9784101269313')] },
  { items: [{ ...googleBook(), volumeInfo: { industryIdentifiers: googleBook().volumeInfo.industryIdentifiers } }] },
  { items: [googleBook(isbn, 'javascript:alert(1)')] },
  { items: [googleBook(isbn, 'https://unrelated.example/cover.jpg')] },
  { items: [googleBook(isbn, 'https://books.google.com/books/content?key=private-key')] },
])('書影がない・ISBN不一致・不正URLの場合は空の結果を返す（%j）', async (data) => {
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => data })
  const baseUrl = await start({ apiKey: 'test-key', fetchImpl })
  const response = await fetch(baseUrl + isbn)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ coverUrl: null, infoUrl: null })
})

test('ISBN-10のXとsmallThumbnailにも対応する', async () => {
  const book = googleBook('477414587X')
  book.volumeInfo.industryIdentifiers[0].type = 'ISBN_10'
  book.volumeInfo.imageLinks = { smallThumbnail: 'https://books.google.com/books/content?id=small' }
  const baseUrl = await start({ apiKey: 'test-key', fetchImpl: async () => ({ ok: true, json: async () => ({ items: [book] }) }) })
  const response = await fetch(baseUrl + '477414587x')
  expect((await response.json()).coverUrl).toContain('id=small')
})

test.each(['bad-isbn', '123', '978410354951200', 'abcdefghij'])('不正なISBN %sはGoogleへ送らない', async (input) => {
  const fetchImpl = vi.fn()
  const baseUrl = await start({ apiKey: 'test-key', fetchImpl })
  expect((await fetch(baseUrl + input)).status).toBe(400)
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('キー未設定は503とし、Googleへ通信しない', async () => {
  const fetchImpl = vi.fn()
  const baseUrl = await start({ apiKey: '', fetchImpl })
  const response = await fetch(baseUrl + isbn)
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ error: 'Google Books API key is not configured' })
  expect(fetchImpl).not.toHaveBeenCalled()
})

test.each(['http', 'network', 'timeout', 'json', 'shape'])('Google側の%sエラーは502にし、キーや内部エラーを漏らさない', async (failure) => {
  const fetchImpl = vi.fn(async () => {
    if (failure === 'network') throw new Error('test-key is secret')
    if (failure === 'timeout') throw new DOMException('test-key', 'TimeoutError')
    return { ok: failure !== 'http', json: async () => {
      if (failure === 'json') throw new Error('test-key')
      return { items: 'invalid' }
    } }
  })
  const baseUrl = await start({ apiKey: 'test-key', fetchImpl })
  const response = await fetch(baseUrl + isbn)
  expect(response.status).toBe(502)
  expect(await response.text()).not.toContain('test-key')
})
