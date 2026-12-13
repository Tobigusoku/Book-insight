import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from './App'

// jsdomでdialogの開閉を再現する。フォーカス制御は実ブラウザで確認する。
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}

HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
  this.dispatchEvent(new Event('close'))
}

describe('App', () => {
  let apiBooks
  let nextId
  let searchFetch
  let coverFetch
  let failingMethod

  const seedBooks = (books) => {
    apiBooks = structuredClone(books)
    nextId = Math.max(0, ...books.map((book) => book.id)) + 1
  }

  const apiResponse = (data, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => structuredClone(data),
  })

  const renderApp = async () => {
    const view = render(<App />)
    await waitFor(() => expect(screen.queryByText('記録を読み込み中...')).not.toBeInTheDocument())
    return view
  }

  const openRegistration = () => {
    fireEvent.click(screen.getByRole('button', { name: '本を追加' }))
  }

  const renderRegistrationApp = async () => {
    const view = await renderApp()
    openRegistration()
    return view
  }

  const renderManualApp = async () => {
    const view = await renderRegistrationApp()
    fireEvent.click(screen.getByRole('button', { name: '手入力で登録' }))
    return view
  }

  const openBook = (title) => {
    fireEvent.click(screen.getByRole('button', { name: `${title}の詳細を開く` }))
  }

  const openBookOptions = (queries = screen) => {
    const summary = queries.getByLabelText(/の操作$/)
    if (!summary.closest('details').open) fireEvent.click(summary)
  }

  const editBookInfo = (queries = screen) => {
    openBookOptions(queries)
    fireEvent.click(queries.getByRole('button', { name: '本の情報を編集' }))
  }

  const deleteFromMenu = (queries = screen) => {
    openBookOptions(queries)
    fireEvent.click(queries.getByRole('button', { name: '削除' }))
  }

  const getReadDateSelect = (form) => {
    const details = form.querySelector('.read-date-options')
    if (details && !details.open) fireEvent.click(details.querySelector('summary'))
    return within(form).getByRole('combobox', { name: '読了時期' })
  }

  const getBookItem = (title) => screen.getByRole('button', { name: `${title}の詳細を開く` }).closest('li')

  const showBooks = (status) => {
    fireEvent.click(within(screen.getByRole('group', { name: '本の表示' })).getByRole('button', { name: status }))
  }

  const advanceAutoSave = async (milliseconds = 500) => {
    await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })
  }

  beforeEach(() => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    localStorage.removeItem('book-insight-books')
    apiBooks = []
    nextId = 1
    failingMethod = null
    searchFetch = vi.fn()
    coverFetch = vi.fn().mockResolvedValue(apiResponse({ coverUrl: null, infoUrl: null }))
    vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
      if (String(input).startsWith('/api/book-covers/')) return coverFetch(input, options)
      if (!String(input).startsWith('/api/books')) return searchFetch(input, options)
      const method = options.method || 'GET'
      if (failingMethod === method) {
        failingMethod = null
        return apiResponse({ error: 'Temporary failure' }, 503)
      }
      if (method === 'GET') return apiResponse(apiBooks)
      if (method === 'POST') {
        const inputBook = JSON.parse(options.body)
        const book = { id: nextId++, coverUrl: null, memo: '', ...inputBook }
        apiBooks.push(book)
        return apiResponse(book, 201)
      }
      const id = Number(String(input).split('/').at(-1))
      const index = apiBooks.findIndex((book) => book.id === id)
      if (index === -1) return apiResponse({ error: 'Book not found' }, 404)
      if (method === 'PATCH') {
        apiBooks[index] = { ...apiBooks[index], ...JSON.parse(options.body) }
        return apiResponse(apiBooks[index])
      }
      if (method === 'DELETE') {
        apiBooks.splice(index, 1)
        return { ok: true, status: 204 }
      }
      throw new Error(`Unexpected method: ${method}`)
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  test('Book Insightという見出しを表示する', async () => {
    await renderApp()

    expect(screen.getByRole('heading', { name: 'Book Insight' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '検索するタイトル' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '本を追加' })).toBeEnabled()
    expect(screen.queryByRole('heading', { name: '登録した本' })).not.toBeInTheDocument()
  })

  test('Open Libraryの失敗時だけGoogleで補完し、出典リンクをボタンの外に表示する', async () => {
    const coverUrl = 'https://covers.openlibrary.org/b/isbn/9784103549512-S.jpg?default=false'
    seedBooks([{ id: 1, title: '成瀬は天下を取りにいく', author: '宮島未奈', status: 'read', rating: 3, readDate: null, coverUrl }])
    const googleCover = { coverUrl: 'https://books.google.com/books/content?id=naruse', infoUrl: 'https://books.google.com/books?id=naruse' }
    coverFetch.mockResolvedValue(apiResponse(googleCover))
    await renderApp()
    const image = screen.getByRole('img', { name: '成瀬は天下を取りにいくの書影' })
    fireEvent.load(image)
    expect(coverFetch).not.toHaveBeenCalled()
    fireEvent.error(image)
    expect(screen.getByText('書影取得中…')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('img', { name: '成瀬は天下を取りにいくの書影' })).toHaveAttribute('src', googleCover.coverUrl))
    expect(coverFetch).toHaveBeenCalledWith('/api/book-covers/9784103549512', {})
    expect(screen.getByRole('link', { name: 'Google Booksで本の情報を見る' })).toHaveAttribute('href', googleCover.infoUrl)
    const attribution = screen.getByRole('link', { name: 'Google Booksで本の情報を見る' })
    expect(within(attribution).getByRole('img', { name: 'Powered by Google' })).toBeInTheDocument()
    expect(attribution.textContent.trim()).toBe('')
    expect(within(screen.getByRole('button', { name: '成瀬は天下を取りにいくの詳細を開く' })).queryByRole('link')).not.toBeInTheDocument()
    expect(apiBooks[0].coverUrl).toBe(coverUrl)
    showBooks('積読')
    showBooks('読了')
    expect(screen.getByRole('img', { name: '成瀬は天下を取りにいくの書影' })).toHaveAttribute('src', googleCover.coverUrl)
    expect(screen.getByRole('link', { name: 'Google Booksで本の情報を見る' })).toHaveAttribute('href', googleCover.infoUrl)
    fireEvent.error(screen.getByRole('img', { name: '成瀬は天下を取りにいくの書影' }))
    expect(screen.getByText('書影なし')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Google Booksで本の情報を見る' })).not.toBeInTheDocument()
    showBooks('積読')
    showBooks('読了')
    expect(screen.getByText('書影なし')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: '成瀬は天下を取りにいくの書影' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Google Booksで本の情報を見る' })).not.toBeInTheDocument()
    expect(coverFetch).toHaveBeenCalledOnce()
  })

  test.each(['missing', 'key', 'network'])('Googleの%s時も代替表示にして、記録の操作を妨げない', async (failure) => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', coverUrl: 'https://covers.openlibrary.org/b/isbn/9784101001012-S.jpg?default=false' }])
    if (failure === 'key') coverFetch.mockResolvedValue(apiResponse({ error: 'Not configured' }, 503))
    if (failure === 'network') coverFetch.mockRejectedValue(new Error('Offline'))
    await renderApp()
    showBooks('積読')
    fireEvent.error(screen.getByRole('img', { name: '雪国の書影' }))
    expect(await screen.findByText('書影なし')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    openBook('雪国')
    expect(screen.getByRole('button', { name: '読了にする' })).toBeEnabled()
    expect(screen.getByRole('textbox', { name: 'メモ（任意）' })).toBeEnabled()
  })

  test.each([null, 'https://example.com/cover.jpg'])('ISBNが判明しない書影 %sはGoogleで推測検索しない', async (coverUrl) => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: null, coverUrl }])
    await renderApp()
    if (coverUrl) fireEvent.error(screen.getByRole('img', { name: '雪国の書影' }))
    expect(screen.getByText('書影なし')).toBeInTheDocument()
    expect(coverFetch).not.toHaveBeenCalled()
  })

  test('補完待ちにタブを切り替えても別の本の書影に混ざらない', async () => {
    const coverUrl = 'https://covers.openlibrary.org/b/isbn/9784101001012-S.jpg?default=false'
    seedBooks([
      { id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: null, coverUrl },
      { id: 2, title: 'こころ', author: '夏目漱石', status: 'unread', coverUrl: null },
    ])
    let resolve
    coverFetch.mockImplementation(() => new Promise((done) => { resolve = done }))
    await renderApp()
    fireEvent.error(screen.getByRole('img', { name: '雪国の書影' }))
    showBooks('積読')
    await act(async () => { resolve(apiResponse({ coverUrl: 'https://books.google.com/books/content?id=yukiguni', infoUrl: 'https://books.google.com/books?id=yukiguni' })) })
    expect(screen.getByText('こころ / 夏目漱石')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'こころの書影' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Google Booksで本の情報を見る' })).not.toBeInTheDocument()
    showBooks('読了')
    expect(screen.getByRole('img', { name: '雪国の書影' })).toHaveAttribute('src', 'https://books.google.com/books/content?id=yukiguni')
    expect(screen.getByRole('link', { name: 'Google Booksで本の情報を見る' })).toHaveAttribute('href', 'https://books.google.com/books?id=yukiguni')
    expect(coverFetch).toHaveBeenCalledOnce()
  })

  test('読了の評価とメモは入力を止めて500ms後にまとめて自動保存する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 4, readDate: { precision: 'day', value: '2026-12-08' }, memo: '元の感想' }])
    await renderApp()
    openBook('雪国')
    const form = screen.getByRole('form', { name: '雪国の読了記録を編集' })
    const rating = within(form).getByRole('slider', { name: '評価' })
    vi.useFakeTimers()
    expect(rating).toHaveAttribute('min', '1')
    expect(rating).toHaveAttribute('max', '5')
    expect(rating).toHaveAttribute('step', '1')
    expect(rating).toHaveValue('4')
    expect(within(form).getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('元の感想')
    expect(screen.queryByRole('button', { name: '読了記録を編集' })).not.toBeInTheDocument()
    expect(within(form).getByText('読了日：2026年12月8日')).toBeInTheDocument()
    expect(form.querySelector('.read-date-options')).not.toHaveAttribute('open')
    expect(within(form).queryByRole('button', { name: '保存' })).not.toBeInTheDocument()
    expect(within(form).queryByRole('button', { name: '変更を取り消す' })).not.toBeInTheDocument()
    await advanceAutoSave()
    expect(fetch).toHaveBeenCalledTimes(1)
    fireEvent.change(rating, { target: { value: '2' } })
    expect(within(form).getByRole('status', { name: '評価の点数' })).toHaveTextContent('2/5')
    expect(apiBooks[0].rating).toBe(4)
    await advanceAutoSave(300)
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), { target: { value: '新しい感想' } })
    await advanceAutoSave(499)
    expect(apiBooks[0].rating).toBe(4)
    await advanceAutoSave(1)
    expect(apiBooks[0]).toMatchObject({ rating: 2, memo: '新しい感想' })
    expect(within(form).getByText('保存済み')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(confirm).not.toHaveBeenCalled()
  })

  test.each([
    [{ precision: 'day', value: '2020-02-03' }, '読了日：2020年2月3日'],
    [{ precision: 'year', value: '2020' }, '読了年：2020年'],
    [null, '読了時期：不明'],
  ])('読了時期 %j を意味の分かる日本語で表示する', async (readDate, label) => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate }])
    await renderApp()
    openBook('雪国')
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(apiBooks[0].readDate).toEqual(readDate)
  })

  test('読了時期を不明に変更すると評価とメモと一緒に自動保存する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: { precision: 'day', value: '2020-02-03' }, memo: '元の感想' }])
    await renderApp()
    openBook('雪国')
    const form = screen.getByRole('form', { name: '雪国の読了記録を編集' })
    fireEvent.change(within(form).getByRole('slider', { name: '評価' }), { target: { value: '5' } })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), { target: { value: '新しい感想' } })
    fireEvent.change(getReadDateSelect(form), { target: { value: 'unknown' } })
    await waitFor(() => expect(apiBooks[0]).toMatchObject({ rating: 5, memo: '新しい感想', readDate: null }))
    expect(within(form).getByRole('slider', { name: '評価' })).toHaveValue('5')
    expect(within(form).getByText('読了時期：不明')).toBeInTheDocument()
  })

  test('本の情報編集と削除は三点の操作メニューから開く', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: null }])
    await renderApp()
    openBook('雪国')
    expect(screen.getByLabelText('雪国の操作').closest('details')).not.toHaveAttribute('open')
    editBookInfo()
    expect(screen.getByRole('form', { name: '雪国のタイトルと著者を編集' })).toBeInTheDocument()
    expect(screen.queryByRole('slider', { name: '評価' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.getByRole('slider', { name: '評価' })).toHaveValue('3')
    expect(screen.getByLabelText('雪国の操作').closest('details')).not.toHaveAttribute('open')
  })

  test('常設の読了記録は保存失敗後もスライダーとメモを保って再試行できる', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: null, memo: '' }])
    await renderApp()
    openBook('雪国')
    fireEvent.change(screen.getByRole('slider', { name: '評価' }), { target: { value: '5' } })
    fireEvent.change(screen.getByRole('textbox', { name: '感想・メモ（任意）' }), { target: { value: '新しい感想' } })
    failingMethod = 'PATCH'
    await screen.findByRole('alert')
    expect(apiBooks[0].rating).toBe(3)
    expect(screen.getByRole('slider', { name: '評価' })).toHaveValue('5')
    expect(screen.getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('新しい感想')
    fireEvent.click(screen.getByRole('button', { name: '再試行' }))
    await waitFor(() => expect(apiBooks[0]).toMatchObject({ rating: 5, memo: '新しい感想' }))
  })

  test('手入力画面は検索を隠し、進行中だった検索の返答も表示しない', async () => {
    let resolveSearch
    searchFetch.mockImplementation(() => new Promise((resolve) => { resolveSearch = resolve }))
    await renderRegistrationApp()
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索', exact: true }))
    fireEvent.click(screen.getByRole('button', { name: '手入力で登録' }))
    expect(screen.getByRole('dialog', { name: '手入力で登録' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '検索するタイトル' })).not.toBeInTheDocument()
    expect(screen.queryByText('検索中...')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '本のタイトル' })).toHaveValue('雪国')
    resolveSearch({ ok: true, text: async () => '<rss><channel><item><title>雪国</title><guid>book-1</guid></item></channel></rss>' })
    await waitFor(() => expect(searchFetch).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByRole('button', { name: '検索に戻る' }))
    expect(screen.getByRole('textbox', { name: '検索するタイトル' })).toHaveValue('雪国')
    expect(screen.queryByRole('region', { name: '検索結果' })).not.toBeInTheDocument()
  })

  test('削除の確認でキャンセルしたらAPIを呼ばず、承認後だけ削除する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    vi.mocked(confirm).mockReturnValueOnce(false)
    const calls = vi.mocked(fetch).mock.calls.length
    deleteFromMenu(screen)
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('雪国'))
    expect(fetch).toHaveBeenCalledTimes(calls)
    expect(apiBooks).toHaveLength(1)
    deleteFromMenu(screen)
    await waitFor(() => expect(apiBooks).toHaveLength(0))
  })

  test('読了の保存確認をキャンセルすると入力を保ち、承認後だけ読了にする', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    expect(screen.getByRole('textbox', { name: 'メモ（任意）' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ（任意）' }), { target: { value: '途中のメモ' } })
    await waitFor(() => expect(screen.getByRole('button', { name: '読了にする' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    const form = screen.getByRole('form', { name: '雪国の読了記録' })
    expect(within(form).getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('途中のメモ')
    vi.mocked(confirm).mockReturnValueOnce(false)
    const calls = vi.mocked(fetch).mock.calls.length
    fireEvent.click(within(form).getByRole('button', { name: '保存' }))
    expect(fetch).toHaveBeenCalledTimes(calls)
    expect(apiBooks[0].status).toBe('unread')
    expect(form).toBeInTheDocument()
    fireEvent.click(within(form).getByRole('button', { name: '保存' }))
    await waitFor(() => expect(apiBooks[0]).toMatchObject({ status: 'read', memo: '途中のメモ' }))
  })

  test('読了として新規追加するときも確認のキャンセルでは登録しない', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    vi.mocked(confirm).mockReturnValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: '追加', exact: true }))
    expect(apiBooks).toHaveLength(0)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('自動保存が終わるまではタブ・詳細・追加を切り替えず、保存後のメモを再表示する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '保存済み' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ（任意）' }), { target: { value: '新しいメモ' } })
    expect(screen.getByRole('button', { name: '本を追加' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '雪国の詳細を閉じる' })).toBeDisabled()
    expect(within(screen.getByRole('group', { name: '本の表示' })).getByRole('button', { name: '読了' })).toBeDisabled()
    await waitFor(() => expect(screen.getByRole('button', { name: '本を追加' })).toBeEnabled())
    showBooks('読了')
    showBooks('積読')
    expect(screen.queryByRole('textbox', { name: 'メモ（任意）' })).not.toBeInTheDocument()
    openBook('雪国')
    expect(screen.getByRole('textbox', { name: 'メモ（任意）' })).toHaveValue('新しいメモ')
    fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    expect(screen.getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('新しいメモ')
  })

  test('メモの保存中にも入力でき、古い応答で入力を上書きせず次の保存を直列に送る', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    const input = screen.getByRole('textbox', { name: 'メモ（任意）' })
    vi.useFakeTimers()
    input.focus()
    fireEvent.change(input, { target: { value: '保存するメモ' } })
    let resolveSave
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve }))
    await advanceAutoSave()
    expect(input).toBeEnabled()
    fireEvent.change(input, { target: { value: '続けて入力したメモ' } })
    await advanceAutoSave(1600)
    expect(fetch).toHaveBeenCalledTimes(2)
    await act(async () => {
      apiBooks[0].memo = '保存するメモ'
      resolveSave(apiResponse(apiBooks[0]))
    })
    expect(input).toHaveValue('続けて入力したメモ')
    await advanceAutoSave()
    expect(apiBooks[0].memo).toBe('続けて入力したメモ')
    expect(input).toHaveFocus()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  test('保存中に元のメモへ戻しても離脱を警告し、最終入力を保存する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '元のメモ' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    vi.useFakeTimers()
    const input = screen.getByRole('textbox', { name: 'メモ（任意）' })
    let resolveSave
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve }))
    fireEvent.change(input, { target: { value: '途中のメモ' } })
    await advanceAutoSave()
    fireEvent.change(input, { target: { value: '元のメモ' } })
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(true)
    expect(input).toBeEnabled()
    expect(screen.getByRole('button', { name: '本を追加' })).toBeDisabled()
    await act(async () => {
      apiBooks[0].memo = '途中のメモ'
      resolveSave(apiResponse(apiBooks[0]))
    })
    await advanceAutoSave()
    expect(apiBooks[0].memo).toBe('元のメモ')
    const savedLeaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(savedLeaving)
    expect(savedLeaving.defaultPrevented).toBe(false)
    expect(screen.getByRole('button', { name: '本を追加' })).toBeEnabled()
  })

  test('自動保存に失敗しても無限に再送せず、変更を保持して再試行する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '元のメモ' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    vi.useFakeTimers()
    failingMethod = 'PATCH'
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ（任意）' }), { target: { value: '新しいメモ' } })
    await advanceAutoSave()
    expect(screen.getByText('未保存の変更があります')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '本を追加' })).toBeDisabled()
    await advanceAutoSave(8000)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(apiBooks[0].memo).toBe('元のメモ')
    fireEvent.click(screen.getByRole('button', { name: '再試行' }))
    await advanceAutoSave()
    expect(apiBooks[0].memo).toBe('新しいメモ')
    expect(screen.getByText('保存済み')).toBeInTheDocument()
  })

  test.each([
    ['unread', '別のメモ'], ['unread', '元のメモ'],
    ['read', '別のメモ'], ['read', '元のメモ'],
  ])('%sの保存失敗後に%sへ変更しても、失敗した値への再入力を自動保存できる', async (status, intermediateMemo) => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status, rating: status === 'read' ? 3 : undefined, readDate: null, memo: '元のメモ' }])
    await renderApp()
    if (status === 'unread') showBooks('積読')
    openBook('雪国')
    vi.useFakeTimers()
    const input = screen.getByRole('textbox', { name: status === 'read' ? '感想・メモ（任意）' : 'メモ（任意）' })
    failingMethod = 'PATCH'
    fireEvent.change(input, { target: { value: '一度失敗したメモ' } })
    await advanceAutoSave()
    expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした')
    fireEvent.change(input, { target: { value: intermediateMemo } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await advanceAutoSave()
    expect(apiBooks[0].memo).toBe(intermediateMemo)
    expect(screen.getByText('保存済み')).toBeInTheDocument()
    const calls = vi.mocked(fetch).mock.calls.length
    fireEvent.change(input, { target: { value: '一度失敗したメモ' } })
    expect(screen.queryByRole('button', { name: '再試行' })).not.toBeInTheDocument()
    await advanceAutoSave()
    expect(apiBooks[0].memo).toBe('一度失敗したメモ')
    expect(fetch).toHaveBeenCalledTimes(calls + 1)
    expect(screen.getByText('保存済み')).toBeInTheDocument()
  })

  test.each(['ready', 'error'])('一覧が%sでも未入力の読了登録をキャンセルできる', async (status) => {
    if (status === 'error') failingMethod = 'GET'
    await renderManualApp()
    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    const form = screen.getByRole('form', { name: '新しい本の読了記録' })
    expect(within(form).getByRole('button', { name: '追加' })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'キャンセル' })).toBeEnabled()
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByRole('form', { name: '新しい本の読了記録' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'メモ（任意）' })).toBeInTheDocument()
    expect(apiBooks).toHaveLength(0)
  })

  test('著者がない検索候補の読了登録も補完せずキャンセルできる', async () => {
    searchFetch.mockResolvedValue({ ok: true, text: async () => '<rss><channel><item><title>雪国</title><guid>book-1</guid></item></channel></rss>' })
    await renderRegistrationApp()
    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: '雪国を追加' }))
    const form = screen.getByRole('form', { name: '新しい本の読了記録' })
    expect(within(form).getByRole('button', { name: '追加' })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'キャンセル' })).toBeEnabled()
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByRole('form', { name: '新しい本の読了記録' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '雪国を追加' })).toBeInTheDocument()
    expect(apiBooks).toHaveLength(0)
  })

  test.each(['new', 'unread', 'read'])('%sの読了フォームは範囲外の年・日付を送信しない', async (mode) => {
    if (mode === 'new') {
      await renderManualApp()
      fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
      fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
      fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    } else {
      seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: mode, rating: mode === 'read' ? 3 : undefined, readDate: null }])
      await renderApp()
      if (mode === 'unread') showBooks('積読')
      openBook('雪国')
      if (mode === 'unread') fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    }
    vi.useFakeTimers()
    const form = screen.getByRole('form', { name: mode === 'new' ? '新しい本の読了記録' : mode === 'read' ? '雪国の読了記録を編集' : '雪国の読了記録' })
    const select = getReadDateSelect(form)
    fireEvent.change(select, { target: { value: 'year' } })
    fireEvent.change(within(form).getByLabelText('読了年'), { target: { value: '0000' } })
    fireEvent.submit(form)
    await advanceAutoSave()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(within(form).getByText('有効な読了時期を入力してください')).toBeInTheDocument()
    if (mode !== 'read') expect(within(form).getByRole('button', { name: mode === 'new' ? '追加' : '保存' })).toBeDisabled()
    fireEvent.change(select, { target: { value: 'day' } })
    const date = within(form).getByLabelText('読了日')
    expect(date).toHaveAttribute('min', '0001-01-01')
    expect(date).toHaveAttribute('max', '9999-12-31')
    for (const value of ['0000-01-01', '10000-01-01', '']) {
      fireEvent.change(date, { target: { value } })
      fireEvent.submit(form)
      await advanceAutoSave()
      expect(fetch).toHaveBeenCalledTimes(1)
    }
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.change(select, { target: { value: 'year' } })
    fireEvent.change(within(form).getByLabelText('読了年'), { target: { value: '2024' } })
    expect(within(form).queryByText('有効な読了時期を入力してください')).not.toBeInTheDocument()
    if (mode === 'read') await advanceAutoSave()
    else await act(async () => { fireEvent.click(within(form).getByRole('button', { name: mode === 'new' ? '追加' : '保存' })) })
    expect(apiBooks[0]).toMatchObject({ status: 'read', readDate: { precision: 'year', value: '2024' } })
  })

  test('年の入力途中では自動保存せず、4桁の有効な年か不明を選んでから保存する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: { precision: 'year', value: '2020' } }])
    await renderApp()
    openBook('雪国')
    vi.useFakeTimers()
    const form = screen.getByRole('form', { name: '雪国の読了記録を編集' })
    const select = getReadDateSelect(form)
    const year = within(form).getByLabelText('読了年')
    for (const value of ['', '202', '0000']) {
      fireEvent.change(year, { target: { value } })
      await advanceAutoSave()
      expect(fetch).toHaveBeenCalledTimes(1)
    }
    fireEvent.change(year, { target: { value: '2024' } })
    await advanceAutoSave()
    expect(apiBooks[0].readDate).toEqual({ precision: 'year', value: '2024' })
    fireEvent.change(select, { target: { value: 'day' } })
    const date = within(form).getByLabelText('読了日')
    expect(date.closest('.date-picker')).toHaveTextContent('年')
    fireEvent.change(date, { target: { value: '' } })
    await advanceAutoSave()
    expect(fetch).toHaveBeenCalledTimes(2)
    fireEvent.change(select, { target: { value: 'unknown' } })
    await advanceAutoSave()
    expect(apiBooks[0].readDate).toBeNull()
  })

  test.each(['info', 'read'])('%s保存中はタブと詳細入力を無効にし、失敗後は入力を保つ', async (mode) => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    if (mode === 'info') editBookInfo(screen)
    if (mode === 'read') fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    const input = screen.getByRole('textbox', { name: mode === 'info' ? '本のタイトル' : mode === 'read' ? '感想・メモ（任意）' : 'メモ（任意）' })
    fireEvent.change(input, { target: { value: '保存する入力' } })
    let rejectSave
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject }))
    fireEvent.click(screen.getByRole('button', { name: '保存', exact: true }))
    const tabs = within(screen.getByRole('group', { name: '本の表示' }))
    expect(tabs.getByRole('button', { name: '読了' })).toBeDisabled()
    expect(tabs.getByRole('button', { name: '積読' })).toBeDisabled()
    expect(input).toBeDisabled()
    rejectSave(new Error('Temporary failure'))
    await screen.findByRole('alert')
    expect(input).toBeEnabled()
    expect(input).toHaveValue('保存する入力')
    expect(tabs.getByRole('button', { name: '読了' })).toBeEnabled()
  })

  test('削除の通信中は自動保存とは区別して読了の入力欄も無効にする', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: null }])
    await renderApp()
    openBook('雪国')
    let resolveDelete
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => { resolveDelete = resolve }))
    deleteFromMenu()
    expect(screen.getByRole('slider', { name: '評価' })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: '感想・メモ（任意）' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '本を追加' })).toBeDisabled()
    await act(async () => { resolveDelete(apiResponse({ error: 'Temporary failure' }, 503)) })
    expect(screen.getByRole('alert')).toHaveTextContent('削除できませんでした')
    expect(screen.getByRole('slider', { name: '評価' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '本を追加' })).toBeEnabled()
    const input = screen.getByRole('textbox', { name: '感想・メモ（任意）' })
    fireEvent.change(input, { target: { value: '保存前に戻すメモ' } })
    fireEvent.change(input, { target: { value: '' } })
    expect(screen.getByRole('alert')).toHaveTextContent('削除できませんでした')
  })

  test('追加画面を開閉でき、開き直すと検索タイトルと著者を空にする', async () => {
    await renderRegistrationApp()
    const dialog = screen.getByRole('dialog', { name: '本を追加' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '検索する著者（任意）' }), { target: { value: '川端康成' } })
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.click(within(dialog).getByRole('button', { name: '追加画面を閉じる' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')

    openRegistration()
    expect(screen.getByRole('textbox', { name: '検索するタイトル' })).toHaveValue('')
    expect(screen.getByRole('textbox', { name: '検索する著者（任意）' })).toHaveValue('')
  })

  test('追加画面を開き直すと前回の検索候補を表示しない', async () => {
    searchFetch.mockResolvedValue({ ok: true, text: async () => '<rss><channel><item><title>雪国</title><guid>book-1</guid></item></channel></rss>' })
    await renderRegistrationApp()
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索', exact: true }))
    await screen.findByRole('button', { name: '雪国を追加' })
    fireEvent.click(screen.getByRole('button', { name: '追加画面を閉じる' }))
    openRegistration()
    expect(screen.queryByRole('region', { name: '検索結果' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '検索', exact: true })).toBeDisabled()
  })

  test('閉じる前の検索が開き直した後に完了しても表示しない', async () => {
    let resolveSearch
    searchFetch.mockImplementation(() => new Promise((resolve) => { resolveSearch = resolve }))
    await renderRegistrationApp()
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索', exact: true }))
    const dialog = screen.getByRole('dialog')
    fireEvent(dialog, new Event('close'))
    openRegistration()
    const text = vi.fn(async () => '<rss><channel><item><title>雪国</title><guid>book-1</guid></item></channel></rss>')
    resolveSearch({ ok: true, text })
    await waitFor(() => expect(text).toHaveBeenCalledOnce())
    expect(screen.getByRole('textbox', { name: '検索するタイトル' })).toHaveValue('')
    expect(screen.queryByRole('region', { name: '検索結果' })).not.toBeInTheDocument()
  })

  test('一覧は読了を初期表示し、積読との間で切り替える', async () => {
    seedBooks([
      { id: 1, title: '積読の本', author: '著者A', status: 'unread' },
      { id: 2, title: '読了の本', author: '著者B', status: 'read', rating: 4, readDate: null },
    ])
    await renderApp()

    const filters = within(screen.getByRole('group', { name: '本の表示' }))
    expect(filters.getAllByRole('button').map((button) => button.textContent)).toEqual(['読了', '積読'])
    expect(filters.queryByRole('button', { name: 'すべて' })).not.toBeInTheDocument()
    expect(filters.getByRole('button', { name: '読了' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('読了の本 / 著者B')).toBeInTheDocument()
    expect(screen.queryByText('積読の本 / 著者A')).not.toBeInTheDocument()

    fireEvent.click(filters.getByRole('button', { name: '積読' }))
    expect(filters.getByRole('button', { name: '積読' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('積読の本 / 著者A')).toBeInTheDocument()
    expect(screen.queryByText('読了の本 / 著者B')).not.toBeInTheDocument()

    fireEvent.click(filters.getByRole('button', { name: '読了' }))
    expect(screen.getByText('読了の本 / 著者B')).toBeInTheDocument()
    expect(screen.queryByText('積読の本 / 著者A')).not.toBeInTheDocument()

    expect(apiBooks).toHaveLength(2)
  })

  test('選択した表示に本がない場合は空表示にする', async () => {
    seedBooks([{ id: 1, title: '積読の本', author: '著者A', status: 'unread' }])
    await renderApp()

    expect(screen.getByText('表示する本がありません')).toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    showBooks('積読')
    expect(screen.getByText('積読の本 / 著者A')).toBeInTheDocument()
  })

  test('積読は新しく登録した本から表示する', async () => {
    seedBooks([
      { id: 1, title: '古い積読', author: '著者A', status: 'unread' },
      { id: 2, title: '読了の本', author: '著者B', status: 'read', rating: 3, readDate: null },
      { id: 3, title: '新しい積読', author: '著者C', status: 'unread' },
    ])
    await renderApp()

    showBooks('積読')
    expect(screen.getAllByRole('listitem').map((item) => within(item).getByRole('button').getAttribute('aria-label')))
      .toEqual(['新しい積読の詳細を開く', '古い積読の詳細を開く'])
    expect(apiBooks.map((book) => book.id)).toEqual([1, 2, 3])
  })

  test('読了は読了時期の新しい順に表示し、不明は最後にする', async () => {
    seedBooks([
      { id: 1, title: '時期不明', author: '著者A', status: 'read', rating: 3, readDate: null },
      { id: 2, title: '2023年', author: '著者B', status: 'read', rating: 3, readDate: { precision: 'year', value: '2023' } },
      { id: 3, title: '2024年のみ', author: '著者C', status: 'read', rating: 3, readDate: { precision: 'year', value: '2024' } },
      { id: 4, title: '2024年5月', author: '著者D', status: 'read', rating: 3, readDate: { precision: 'day', value: '2024-05-01' } },
      { id: 5, title: '2024年8月', author: '著者E', status: 'read', rating: 3, readDate: { precision: 'day', value: '2024-08-01' } },
    ])
    await renderApp()

    expect(screen.getAllByRole('listitem').map((item) => within(item).getByRole('button').getAttribute('aria-label')))
      .toEqual([
        '2024年8月の詳細を開く',
        '2024年5月の詳細を開く',
        '2024年のみの詳細を開く',
        '2023年の詳細を開く',
        '時期不明の詳細を開く',
      ])
  })

  test('入力した本のタイトルを保持する', async () => {
    await renderManualApp()

    const titleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    fireEvent.change(titleInput, { target: { value: '銀河鉄道の夜' } })

    expect(titleInput).toHaveValue('銀河鉄道の夜')
  })

  test('タイトルと著者を登録し、入力欄を空にする', async () => {
    await renderManualApp()

    const titleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    const authorInput = screen.getByRole('textbox', { name: '著者' })
    fireEvent.change(titleInput, { target: { value: ' 銀河鉄道の夜 ' } })
    fireEvent.change(authorInput, { target: { value: ' 宮沢賢治 ' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    const bookItem = await screen.findByRole('listitem')
    expect(within(screen.getByRole('group', { name: '本の表示' })).getByRole('button', { name: '積読' }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(bookItem).toHaveTextContent('銀河鉄道の夜 / 宮沢賢治')
    expect(within(bookItem).queryByText('積読')).not.toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({
      title: '銀河鉄道の夜',
      author: '宮沢賢治',
      status: 'unread',
    })
    expect(apiBooks[0].memo).toBe('')
    expect(apiBooks[0].coverUrl).toBeNull()
    expect(within(bookItem).getByText('書影なし')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '感想・メモ' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '手入力で登録' })).not.toBeInTheDocument()
  })

  test('APIサーバー再起動後の追加で古い本とIDが重なっても一覧を同期する', async () => {
    seedBooks([{ id: 1, title: '古い本', author: '著者A', status: 'unread', memo: '' }])
    const { unmount } = await renderApp()
    showBooks('積読')
    openBook('古い本')
    openRegistration()
    fireEvent.click(screen.getByRole('button', { name: '手入力で登録' }))

    seedBooks([])
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '新しい本' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '著者B' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    await screen.findByText('新しい本 / 著者B')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText('古い本 / 著者A')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '新しい本の詳細を閉じる' })).toHaveAttribute('aria-expanded', 'true')

    unmount()
    await renderApp()
    showBooks('積読')
    expect(screen.getByText('新しい本 / 著者B')).toBeInTheDocument()
  })

  test('登録後の一覧再取得が失敗しても二重登録せず再読み込みできる', async () => {
    await renderManualApp()
    const titleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    fireEvent.change(titleInput, { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    failingMethod = 'GET'
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('登録は完了しましたが一覧を読み込めませんでした')
    expect(apiBooks).toHaveLength(1)
    expect(screen.queryByRole('region', { name: '手入力で登録' })).not.toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }))
    expect(await screen.findByText('雪国 / 川端康成')).toBeInTheDocument()
    expect(apiBooks).toHaveLength(1)
  })

  test('積読として登録するときメモも保存できる', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'メモ（任意）' }), { target: { value: ' 途中のメモ ' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    expect(await within(await screen.findByRole('listitem')).findByText('途中のメモ')).toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({ status: 'unread', memo: '途中のメモ' })
    expect(screen.queryByRole('region', { name: '手入力で登録' })).not.toBeInTheDocument()
  })

  test('積読のメモを編集し、読了にした後も引き継ぐ', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '最初のメモ' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    const memoForm = screen.getByRole('form', { name: '雪国のメモを編集' })
    fireEvent.change(within(memoForm).getByRole('textbox', { name: 'メモ（任意）' }), {
      target: { value: ' 読んでいる途中の感想 ' },
    })

    await waitFor(() => expect(apiBooks[0].memo).toBe('読んでいる途中の感想'))
    expect(screen.getByRole('textbox', { name: 'メモ（任意）' })).toHaveValue(' 読んでいる途中の感想 ')
    expect(apiBooks[0]).toMatchObject({ status: 'unread', memo: '読んでいる途中の感想' })

    await waitFor(() => expect(screen.getByRole('button', { name: '読了にする' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    const readForm = screen.getByRole('form', { name: '雪国の読了記録' })
    expect(within(readForm).getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('読んでいる途中の感想')
    fireEvent.click(within(readForm).getByRole('button', { name: '保存' }))

    await waitFor(() => expect(screen.getByText('3/5')).toBeInTheDocument())
    expect(apiBooks[0]).toMatchObject({ status: 'read', memo: '読んでいる途中の感想' })
  })

  test('積読のメモは保存・取消ボタンなしで空にする変更も自動保存する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '元のメモ' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    const form = screen.getByRole('form', { name: '雪国のメモを編集' })
    expect(within(form).queryByRole('button', { name: '保存' })).not.toBeInTheDocument()
    expect(within(form).queryByRole('button', { name: '変更を取り消す' })).not.toBeInTheDocument()
    fireEvent.change(within(form).getByRole('textbox', { name: 'メモ（任意）' }), { target: { value: '' } })
    await waitFor(() => expect(apiBooks[0].memo).toBe(''))
    expect(screen.getByRole('textbox', { name: 'メモ（任意）' })).toHaveValue('')
  })

  test('積読のメモ保存に失敗したら編集内容を残して再試行できる', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread', memo: '元のメモ' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    const form = screen.getByRole('form', { name: '雪国のメモを編集' })
    fireEvent.change(within(form).getByRole('textbox', { name: 'メモ（任意）' }), { target: { value: '新しいメモ' } })
    failingMethod = 'PATCH'

    expect(await screen.findByRole('alert')).toHaveTextContent('メモを保存できませんでした')
    expect(within(form).getByRole('textbox', { name: 'メモ（任意）' })).toHaveValue('新しいメモ')
    expect(apiBooks[0].memo).toBe('元のメモ')

    fireEvent.click(within(form).getByRole('button', { name: '再試行' }))
    await waitFor(() => expect(apiBooks[0].memo).toBe('新しいメモ'))
    expect(screen.getByRole('textbox', { name: 'メモ（任意）' })).toHaveValue('新しいメモ')
  })

  test('タイトルと著者の両方がないと追加できない', async () => {
    await renderManualApp()

    const titleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    const authorInput = screen.getByRole('textbox', { name: '著者' })
    const addButton = screen.getByRole('button', { name: '追加' })

    expect(addButton).toBeDisabled()
    fireEvent.change(titleInput, { target: { value: '銀河鉄道の夜' } })
    expect(addButton).toBeDisabled()
    fireEvent.change(authorInput, { target: { value: '   ' } })
    expect(addButton).toBeDisabled()
    fireEvent.change(authorInput, { target: { value: '宮沢賢治' } })
    expect(addButton).toBeEnabled()
    fireEvent.change(titleInput, { target: { value: '   ' } })
    expect(addButton).toBeDisabled()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  test('新規登録で読了を選ぶと評価3と今日の日付で保存する', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2024, 5, 1, 12))
    const { unmount } = await renderManualApp()

    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    const form = screen.getByRole('form', { name: '新しい本の読了記録' })
    const addButton = within(form).getByRole('button', { name: '追加' })
    expect(addButton).toBeDisabled()
    expect(within(form).getByRole('slider', { name: '評価' })).toHaveValue('3')
    expect(within(form).getByLabelText('読了日')).toHaveValue('2024-06-01')

    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), {
      target: { value: '銀河鉄道の夜' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), {
      target: { value: '宮沢賢治' },
    })
    expect(addButton).toBeEnabled()
    fireEvent.click(addButton)

    const bookItem = await screen.findByRole('listitem')
    expect(within(bookItem).getByText('3/5')).toBeInTheDocument()
    expect(within(bookItem).getByText('読了日：2024年6月1日')).toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({
      title: '銀河鉄道の夜',
      author: '宮沢賢治',
      status: 'read',
      rating: 3,
      readDate: { precision: 'day', value: '2024-06-01' },
      memo: '',
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    openRegistration()
    expect(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '積読' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('form', { name: '新しい本の読了記録' })).not.toBeInTheDocument()

    unmount()
    await renderApp()
    openBook('銀河鉄道の夜')
    expect(screen.getByText('3/5')).toBeInTheDocument()
  })

  test('読了として新規登録するとき年のみ・評価・メモを選べる', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), {
      target: { value: 'こころ' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), {
      target: { value: '夏目漱石' },
    })
    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))

    const form = screen.getByRole('form', { name: '新しい本の読了記録' })
    fireEvent.change(within(form).getByRole('slider', { name: '評価' }), {
      target: { value: '5' },
    })
    fireEvent.change(getReadDateSelect(form), {
      target: { value: 'year' },
    })
    fireEvent.change(within(form).getByLabelText('読了年'), {
      target: { value: '2019' },
    })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), {
      target: { value: ' また読みたい ' },
    })
    fireEvent.click(within(form).getByRole('button', { name: '追加' }))

    await waitFor(() => expect(screen.getByText('5/5')).toBeInTheDocument())
    expect(screen.getByText('読了年：2019年')).toBeInTheDocument()
    expect(screen.getByText('また読みたい')).toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({
      status: 'read',
      rating: 5,
      readDate: { precision: 'year', value: '2019' },
      memo: 'また読みたい',
    })
  })

  test('読了登録をキャンセルすると積読として追加できる', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), {
      target: { value: '雪国' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), {
      target: { value: '川端康成' },
    })
    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    const form = screen.getByRole('form', { name: '新しい本の読了記録' })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), {
      target: { value: '保存しないメモ' },
    })
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }))
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    await screen.findByRole('listitem')
    const book = apiBooks[0]
    expect(book.status).toBe('unread')
    expect(book.memo).toBe('')
    expect(within(screen.getByRole('listitem')).queryByText('積読')).not.toBeInTheDocument()
  })

  test('選んだ本だけを削除する', async () => {
    await renderManualApp()

    const titleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    const authorInput = screen.getByRole('textbox', { name: '著者' })
    const addButton = screen.getByRole('button', { name: '追加' })

    fireEvent.change(titleInput, { target: { value: '銀河鉄道の夜' } })
    fireEvent.change(authorInput, { target: { value: '宮沢賢治' } })
    fireEvent.click(addButton)
    await screen.findByText('銀河鉄道の夜 / 宮沢賢治')
    openRegistration()
    fireEvent.click(screen.getByRole('button', { name: '手入力で登録' }))
    const nextTitleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    const nextAuthorInput = screen.getByRole('textbox', { name: '著者' })
    const nextAddButton = screen.getByRole('button', { name: '追加' })
    fireEvent.change(nextTitleInput, { target: { value: 'こころ' } })
    fireEvent.change(nextAuthorInput, { target: { value: '夏目漱石' } })
    fireEvent.click(nextAddButton)
    await screen.findByText('こころ / 夏目漱石')

    const firstBook = getBookItem('銀河鉄道の夜')
    openBook('銀河鉄道の夜')
    deleteFromMenu(within(firstBook))

    await waitFor(() => expect(screen.queryByText('銀河鉄道の夜 / 宮沢賢治')).not.toBeInTheDocument())
    expect(screen.getByText('こころ / 夏目漱石')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  test('追加と削除した本をAPIに保存し、再表示後も復元する', async () => {
    const { unmount } = await renderManualApp()
    const titleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    const authorInput = screen.getByRole('textbox', { name: '著者' })
    const addButton = screen.getByRole('button', { name: '追加' })

    fireEvent.change(titleInput, { target: { value: '銀河鉄道の夜' } })
    fireEvent.change(authorInput, { target: { value: '宮沢賢治' } })
    fireEvent.click(addButton)
    await screen.findByText('銀河鉄道の夜 / 宮沢賢治')
    openRegistration()
    fireEvent.click(screen.getByRole('button', { name: '手入力で登録' }))
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: 'こころ' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '夏目漱石' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    await screen.findByText('こころ / 夏目漱石')

    expect(apiBooks).toHaveLength(2)

    unmount()
    await renderApp()
    showBooks('積読')
    expect(screen.getByText('銀河鉄道の夜 / 宮沢賢治')).toBeInTheDocument()
    expect(screen.getByText('こころ / 夏目漱石')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '削除' })).not.toBeInTheDocument()
    expect(apiBooks.map((book) => book.status))
      .toEqual(['unread', 'unread'])

    openRegistration()
    fireEvent.click(screen.getByRole('button', { name: '手入力で登録' }))
    const restoredTitleInput = screen.getByRole('textbox', { name: '本のタイトル' })
    const restoredAuthorInput = screen.getByRole('textbox', { name: '著者' })
    fireEvent.change(restoredTitleInput, { target: { value: '人間失格' } })
    fireEvent.change(restoredAuthorInput, { target: { value: '太宰治' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    await screen.findByText('人間失格 / 太宰治')

    const books = apiBooks
    expect(books).toHaveLength(3)
    expect(books.map((book) => book.author)).toEqual(['宮沢賢治', '夏目漱石', '太宰治'])
    expect(new Set(books.map((book) => book.id)).size).toBe(3)

    const bookToDelete = getBookItem('こころ')
    openBook('こころ')
    deleteFromMenu(within(bookToDelete))

    await waitFor(() => expect(apiBooks.map((book) => book.title))
      .toEqual(['銀河鉄道の夜', '人間失格']))
  })

  test('以前のlocalStorageの記録は読み込まない', async () => {
    localStorage.setItem('book-insight-books', JSON.stringify([
      { id: 1, title: '銀河鉄道の夜', memo: '読後の感想' },
    ]))

    await renderApp()

    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    expect(localStorage.getItem('book-insight-books')).toContain('銀河鉄道の夜')
  })

  test('本を開くまで状態とメモを隠し、別の本を開くと前の本を閉じる', async () => {
    seedBooks([
      { id: 1, title: 'こころ', author: '夏目漱石', status: 'read', rating: 5, readDate: null, memo: '読後の感想' },
      { id: 2, title: '雪国', author: '川端康成', status: 'unread' },
    ])
    await renderApp()
    const firstBook = getBookItem('こころ')

    expect(within(firstBook).getByRole('button', { name: 'こころの詳細を開く' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(firstBook).queryByText('5/5')).not.toBeInTheDocument()
    expect(within(firstBook).queryByText('読後の感想')).not.toBeInTheDocument()

    openBook('こころ')
    expect(within(firstBook).getByRole('button', { name: 'こころの詳細を閉じる' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(firstBook).getByText('5/5')).toBeInTheDocument()
    expect(within(firstBook).getByText('読後の感想')).toBeInTheDocument()

    showBooks('積読')
    const secondBook = getBookItem('雪国')
    expect(within(secondBook).queryByText('積読')).not.toBeInTheDocument()
    openBook('雪国')
    expect(within(secondBook).queryByText('積読')).not.toBeInTheDocument()
    fireEvent.click(within(secondBook).getByRole('button', { name: '雪国の詳細を閉じる' }))
    expect(within(secondBook).queryByText('積読')).not.toBeInTheDocument()
    showBooks('読了')
    expect(screen.getByRole('button', { name: 'こころの詳細を開く' })).toHaveAttribute('aria-expanded', 'false')
  })

  test('詳細を閉じると未保存の編集フォームは破棄される', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'unread' }])
    await renderApp()
    showBooks('積読')

    openBook('雪国')
    fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    fireEvent.change(screen.getByRole('textbox', { name: '感想・メモ（任意）' }), {
      target: { value: '保存しないメモ' },
    })
    fireEvent.click(screen.getByRole('button', { name: '雪国の詳細を閉じる' }))
    expect(screen.queryByRole('form', { name: '雪国の読了記録' })).not.toBeInTheDocument()

    openBook('雪国')
    fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    expect(screen.getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('')
    expect(apiBooks[0].status).toBe('unread')
  })

  test('積読を読了にすると初期評価3と今日の日付を保存し、再表示後も残る', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2024, 5, 1, 12))
    const { unmount } = await renderManualApp()

    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), {
      target: { value: '銀河鉄道の夜' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), {
      target: { value: '宮沢賢治' },
    })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    const bookItem = await screen.findByRole('listitem')
    fireEvent.click(within(bookItem).getByRole('button', { name: '読了にする' }))
    const form = within(bookItem).getByRole('form', { name: '銀河鉄道の夜の読了記録' })
    expect(within(form).getByRole('slider', { name: '評価' })).toHaveValue('3')
    expect(within(form).getByLabelText('読了日')).toHaveValue('2024-06-01')
    fireEvent.click(within(form).getByRole('button', { name: '保存' }))

    await waitFor(() => expect(within(bookItem).getByText('3/5')).toBeInTheDocument())
    expect(within(bookItem).getByText('読了日：2024年6月1日')).toBeInTheDocument()
    expect(within(bookItem).queryByRole('button', { name: '読了にする' })).not.toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({
      status: 'read',
      rating: 3,
      readDate: { precision: 'day', value: '2024-06-01' },
      memo: '',
    })

    unmount()
    await renderApp()
    openBook('銀河鉄道の夜')
    expect(screen.getByText('3/5')).toBeInTheDocument()
    expect(screen.getByText('読了日：2024年6月1日')).toBeInTheDocument()
  })

  test('読了時期を年のみで記録し、評価と感想も保存できる', async () => {
    seedBooks([
      { id: 1, title: 'こころ', author: '夏目漱石', status: 'unread' },
    ])
    await renderApp()
    showBooks('積読')

    const bookItem = screen.getByRole('listitem')
    openBook('こころ')
    fireEvent.click(within(bookItem).getByRole('button', { name: '読了にする' }))
    const form = within(bookItem).getByRole('form', { name: 'こころの読了記録' })
    fireEvent.change(within(form).getByRole('slider', { name: '評価' }), {
      target: { value: '5' },
    })
    fireEvent.change(getReadDateSelect(form), {
      target: { value: 'year' },
    })
    fireEvent.change(within(form).getByLabelText('読了年'), {
      target: { value: '2020' },
    })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), {
      target: { value: ' また読みたい ' },
    })
    fireEvent.click(within(form).getByRole('button', { name: '保存' }))

    await waitFor(() => expect(within(bookItem).getByText('5/5')).toBeInTheDocument())
    expect(within(bookItem).getByText('読了年：2020年')).toBeInTheDocument()
    expect(within(bookItem).getByText('また読みたい')).toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({
      status: 'read',
      rating: 5,
      readDate: { precision: 'year', value: '2020' },
      memo: 'また読みたい',
    })
  })

  test('読了時期を不明にでき、キャンセル時は積読のままにする', async () => {
    seedBooks([
      { id: 1, title: '雪国', author: '川端康成', status: 'unread' },
    ])
    await renderApp()
    showBooks('積読')

    const bookItem = screen.getByRole('listitem')
    openBook('雪国')
    fireEvent.click(within(bookItem).getByRole('button', { name: '読了にする' }))
    const form = within(bookItem).getByRole('form', { name: '雪国の読了記録' })
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }))
    expect(within(bookItem).queryByText('積読')).not.toBeInTheDocument()
    expect(apiBooks[0].status).toBe('unread')

    fireEvent.click(within(bookItem).getByRole('button', { name: '読了にする' }))
    const reopenedForm = within(bookItem).getByRole('form', { name: '雪国の読了記録' })
    fireEvent.change(within(reopenedForm).getByRole('combobox', { name: '読了時期' }), {
      target: { value: 'unknown' },
    })
    expect(within(reopenedForm).queryByLabelText('読了日')).not.toBeInTheDocument()
    fireEvent.click(within(reopenedForm).getByRole('button', { name: '保存' }))

    await waitFor(() => expect(within(bookItem).getByText('読了時期：不明')).toBeInTheDocument())
    expect(apiBooks[0].readDate).toBeNull()
  })

  test('読了年が空なら保存しない', async () => {
    seedBooks([
      { id: 1, title: '雪国', author: '川端康成', status: 'unread' },
    ])
    await renderApp()
    showBooks('積読')

    openBook('雪国')
    fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    const form = screen.getByRole('form', { name: '雪国の読了記録' })
    fireEvent.change(getReadDateSelect(form), {
      target: { value: 'year' },
    })
    fireEvent.change(within(form).getByLabelText('読了年'), { target: { value: '' } })
    fireEvent.submit(form)

    expect(within(screen.getByRole('listitem')).queryByText('積読')).not.toBeInTheDocument()
    expect(apiBooks[0].status).toBe('unread')
  })

  test('選んだ本だけを読了にする', async () => {
    seedBooks([
      { id: 1, title: 'こころ', author: '夏目漱石', status: 'unread' },
      { id: 2, title: '雪国', author: '川端康成', status: 'unread' },
    ])
    await renderApp()
    showBooks('積読')

    const firstBook = getBookItem('こころ')
    openBook('こころ')
    fireEvent.click(within(firstBook).getByRole('button', { name: '読了にする' }))
    fireEvent.click(within(firstBook).getByRole('button', { name: '保存' }))

    await waitFor(() => expect(within(firstBook).getByText('3/5')).toBeInTheDocument())
    expect(within(screen.getByRole('group', { name: '本の表示' })).getByRole('button', { name: '読了' }))
      .toHaveAttribute('aria-pressed', 'true')
    showBooks('積読')
    const secondBook = getBookItem('雪国')
    openBook('雪国')
    expect(within(secondBook).queryByText('積読')).not.toBeInTheDocument()
    expect(apiBooks.map((book) => book.status))
      .toEqual(['read', 'unread'])
  })

  test('読了済みの評価・読了時期・メモを編集して保存できる', async () => {
    seedBooks([
      {
        id: 1,
        title: 'こころ',
        author: '夏目漱石',
        status: 'read',
        rating: 5,
        readDate: { precision: 'year', value: '2018' },
        memo: '前の感想',
      },
      { id: 2, title: '雪国', author: '川端康成', status: 'unread' },
    ])
    const { unmount } = await renderApp()

    const firstBook = getBookItem('こころ')
    openBook('こころ')
    const form = within(firstBook).getByRole('form', { name: 'こころの読了記録を編集' })
    expect(within(form).getByRole('slider', { name: '評価' })).toHaveValue('5')
    expect(getReadDateSelect(form)).toHaveValue('year')
    expect(within(form).getByLabelText('読了年')).toHaveValue('2018')
    expect(within(form).getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('前の感想')

    fireEvent.change(within(form).getByRole('slider', { name: '評価' }), {
      target: { value: '2' },
    })
    fireEvent.change(getReadDateSelect(form), {
      target: { value: 'day' },
    })
    fireEvent.change(within(form).getByLabelText('読了日'), {
      target: { value: '2023-04-05' },
    })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), {
      target: { value: ' 新しい感想 ' },
    })

    await waitFor(() => expect(apiBooks[0].memo).toBe('新しい感想'))
    expect(within(firstBook).getByText('2/5')).toBeInTheDocument()
    expect(within(firstBook).getByText('読了日：2023年4月5日')).toBeInTheDocument()
    expect(within(firstBook).getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue(' 新しい感想 ')
    await waitFor(() => expect(screen.getByRole('button', { name: '本を追加' })).toBeEnabled())
    showBooks('積読')
    const secondBook = getBookItem('雪国')
    openBook('雪国')
    expect(within(secondBook).queryByText('積読')).not.toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({
      title: 'こころ',
      author: '夏目漱石',
      status: 'read',
      rating: 2,
      readDate: { precision: 'day', value: '2023-04-05' },
      memo: '新しい感想',
    })

    unmount()
    await renderApp()
    openBook('こころ')
    expect(screen.getByText('2/5')).toBeInTheDocument()
    expect(screen.getByText('新しい感想')).toBeInTheDocument()
  })

  test('自動保存前に元の値へ手で戻した場合は更新APIを呼ばない', async () => {
    seedBooks([
      {
        id: 1,
        title: '雪国',
        author: '川端康成',
        status: 'read',
        rating: 3,
        readDate: null,
        memo: '元の感想',
      },
    ])
    await renderApp()
    vi.useFakeTimers()

    openBook('雪国')
    const form = screen.getByRole('form', { name: '雪国の読了記録を編集' })
    expect(getReadDateSelect(form)).toHaveValue('unknown')
    fireEvent.change(within(form).getByRole('slider', { name: '評価' }), {
      target: { value: '4' },
    })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), {
      target: { value: '保存しない感想' },
    })
    fireEvent.change(within(form).getByRole('slider', { name: '評価' }), { target: { value: '3' } })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), { target: { value: '元の感想' } })
    await advanceAutoSave()

    expect(screen.getByText('3/5')).toBeInTheDocument()
    expect(screen.getByText('元の感想')).toBeInTheDocument()
    expect(apiBooks[0].rating).toBe(3)
    expect(screen.getByRole('slider', { name: '評価' })).toHaveValue('3')
    expect(screen.getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('元の感想')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test('タイトルと著者を編集し、読了記録を保ったまま保存できる', async () => {
    seedBooks([
      {
        id: 1,
        title: 'こころ',
        author: '夏目漱石',
        status: 'read',
        rating: 5,
        readDate: { precision: 'year', value: '2020' },
        memo: '印象に残った',
      },
      { id: 2, title: '雪国', author: '川端康成', status: 'unread' },
    ])
    const { unmount } = await renderApp()

    const firstBook = getBookItem('こころ')
    openBook('こころ')
    editBookInfo(within(firstBook))
    const form = within(firstBook).getByRole('form', { name: 'こころのタイトルと著者を編集' })
    expect(within(form).getByRole('textbox', { name: '本のタイトル' })).toHaveValue('こころ')
    expect(within(form).getByRole('textbox', { name: '著者' })).toHaveValue('夏目漱石')
    fireEvent.change(within(form).getByRole('textbox', { name: '本のタイトル' }), {
      target: { value: ' こころ 改訂版 ' },
    })
    fireEvent.change(within(form).getByRole('textbox', { name: '著者' }), {
      target: { value: ' 夏目 漱石 ' },
    })
    fireEvent.click(within(form).getByRole('button', { name: '保存' }))

    expect(await within(firstBook).findByText('こころ 改訂版 / 夏目 漱石')).toBeInTheDocument()
    expect(within(firstBook).getByText('5/5')).toBeInTheDocument()
    expect(within(firstBook).getByText('印象に残った')).toBeInTheDocument()
    showBooks('積読')
    const secondBook = getBookItem('雪国')
    expect(within(secondBook).getByText('雪国 / 川端康成')).toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({
      title: 'こころ 改訂版',
      author: '夏目 漱石',
      status: 'read',
      rating: 5,
      readDate: { precision: 'year', value: '2020' },
      memo: '印象に残った',
    })

    unmount()
    await renderApp()
    expect(await screen.findByText('こころ 改訂版 / 夏目 漱石')).toBeInTheDocument()
  })

  test('空白だけのタイトル・著者は保存できず、キャンセルすると元に戻る', async () => {
    seedBooks([
      { id: 1, title: '雪国', author: '川端康成', status: 'unread' },
    ])
    await renderApp()
    showBooks('積読')

    openBook('雪国')
    editBookInfo(screen)
    const form = screen.getByRole('form', { name: '雪国のタイトルと著者を編集' })
    const titleInput = within(form).getByRole('textbox', { name: '本のタイトル' })
    const authorInput = within(form).getByRole('textbox', { name: '著者' })
    const saveButton = within(form).getByRole('button', { name: '保存' })
    fireEvent.change(titleInput, { target: { value: '   ' } })
    expect(saveButton).toBeDisabled()
    fireEvent.change(titleInput, { target: { value: '雪国 新版' } })
    fireEvent.change(authorInput, { target: { value: '   ' } })
    expect(saveButton).toBeDisabled()
    fireEvent.submit(form)
    expect(apiBooks[0].title).toBe('雪国')
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }))

    expect(screen.getByText('雪国 / 川端康成')).toBeInTheDocument()
    editBookInfo(screen)
    const reopenedForm = screen.getByRole('form', { name: '雪国のタイトルと著者を編集' })
    expect(within(reopenedForm).getByRole('textbox', { name: '本のタイトル' })).toHaveValue('雪国')
    expect(within(reopenedForm).getByRole('textbox', { name: '著者' })).toHaveValue('川端康成')
  })

  test('読了記録の自動保存前は情報編集を開かず、保存後に切り替える', async () => {
    seedBooks([
      { id: 1, title: 'こころ', author: '夏目漱石', status: 'read', rating: 3, readDate: null, memo: '元のメモ' },
    ])
    await renderApp()

    openBook('こころ')
    fireEvent.change(screen.getByRole('textbox', { name: '感想・メモ（任意）' }), {
      target: { value: '未保存のメモ' },
    })
    editBookInfo(screen)

    expect(screen.queryByRole('form', { name: 'こころのタイトルと著者を編集' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('こころの操作')).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(screen.getByLabelText('こころの操作')).toHaveAttribute('aria-disabled', 'false'))
    editBookInfo(screen)

    expect(screen.queryByRole('form', { name: 'こころの読了記録を編集' })).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'こころのタイトルと著者を編集' })).toBeInTheDocument()
    expect(apiBooks[0].memo).toBe('未保存のメモ')
  })

  test('本を検索して候補から読了として登録できる', async () => {
    const fetchMock = searchFetch.mockResolvedValue({
      ok: true,
      text: async () => `
        <rss xmlns:dc="http://purl.org/dc/elements/1.1/"
          xmlns:dcndl="http://ndl.go.jp/dcndl/terms/"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
          <channel><item>
            <title>成瀬は天下を取りにいく</title>
            <guid>https://ndlsearch.ndl.go.jp/books/123</guid>
            <dc:creator>宮島未奈</dc:creator>
            <dc:publisher>新潮社</dc:publisher>
            <dc:identifier xsi:type="dcndl:ISBN">978-4-10-354951-2</dc:identifier>
          </item></channel>
        </rss>`,
    })
    await renderRegistrationApp()

    const titleInput = screen.getByRole('textbox', { name: '検索するタイトル' })
    fireEvent.change(titleInput, { target: { value: '成瀬は天下を取りにいく' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    const addButton = await screen.findByRole('button', { name: '成瀬は天下を取りにいく（新潮社）を追加' })
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('title')).toBe('成瀬は天下を取りにいく')
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('mediatype')).toBe('books')
    expect(screen.getByText('宮島未奈')).toBeInTheDocument()
    expect(screen.getByText('新潮社')).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://covers.openlibrary.org/b/isbn/9784103549512-S.jpg?default=false')

    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    fireEvent.click(addButton)
    expect(addButton).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://covers.openlibrary.org/b/isbn/9784103549512-S.jpg?default=false')
    fireEvent.click(within(screen.getByRole('form', { name: '新しい本の読了記録' })).getByRole('button', { name: '追加' }))
    await screen.findByText('成瀬は天下を取りにいく / 宮島未奈')
    expect(apiBooks[0]).toMatchObject({
      title: '成瀬は天下を取りにいく',
      author: '宮島未奈',
      coverUrl: 'https://covers.openlibrary.org/b/isbn/9784103549512-S.jpg?default=false',
      status: 'read',
      rating: 3,
    })
    expect(within(screen.getByRole('listitem')).getByRole('img', { name: '成瀬は天下を取りにいくの書影' }))
      .toHaveAttribute('src', 'https://covers.openlibrary.org/b/isbn/9784103549512-S.jpg?default=false')
  })

  test('同じ題名の候補を出版社で見分け、選んだ版の書影で積読に追加する', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => `
        <rss xmlns:dc="http://purl.org/dc/elements/1.1/"
          xmlns:dcndl="http://ndl.go.jp/dcndl/terms/"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
          <channel>
            <item><title>ペスト</title><guid>iw-nami</guid><dc:creator>Camus, Albert, 1913-1960</dc:creator><dc:publisher>岩波書店</dc:publisher><dc:identifier xsi:type="dcndl:ISBN">1111111111</dc:identifier></item>
            <item><title>ペスト</title><guid>shincho</guid><dc:creator>Camus, Albert, 1913-1960</dc:creator><dc:publisher>新潮社</dc:publisher><dc:identifier xsi:type="dcndl:ISBN">2222222222</dc:identifier></item>
          </channel>
        </rss>`,
    })
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: 'ペスト' } })
    fireEvent.change(screen.getByRole('textbox', { name: '検索する著者（任意）' }), { target: { value: 'カミュ' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    const results = await screen.findByRole('region', { name: '検索結果' })
    const candidates = within(results).getAllByRole('listitem')
    expect(within(candidates[0]).getByText('岩波書店')).toBeInTheDocument()
    expect(within(candidates[1]).getByText('新潮社')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '手入力で登録' })).not.toBeInTheDocument()
    fireEvent.click(within(candidates[1]).getByRole('button', { name: 'ペスト（新潮社）を追加' }))

    expect(await screen.findByText('ペスト / Camus Albert')).toBeInTheDocument()
    expect(apiBooks[0]).toMatchObject({ status: 'unread', coverUrl: 'https://covers.openlibrary.org/b/isbn/2222222222-S.jpg?default=false' })
    expect(screen.queryByRole('region', { name: '検索結果' })).not.toBeInTheDocument()
  })

  test('候補から読了の入力をキャンセルしても追加されず、書影は残る', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => '<rss xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcndl="http://ndl.go.jp/dcndl/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><channel><item><title>雪国</title><guid>book-1</guid><dc:creator>川端康成</dc:creator><dc:identifier xsi:type="dcndl:ISBN">9784101001012</dc:identifier></item></channel></rss>',
    })
    await renderRegistrationApp()
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))
    await screen.findByRole('button', { name: '雪国を追加' })
    fireEvent.click(within(screen.getByRole('group', { name: '登録時の状態' })).getByRole('button', { name: '読了' }))
    fireEvent.click(screen.getByRole('button', { name: '雪国を追加' }))

    const form = screen.getByRole('form', { name: '新しい本の読了記録' })
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }))

    expect(apiBooks).toEqual([])
    expect(screen.queryByRole('form', { name: '新しい本の読了記録' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '雪国を追加' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '雪国の書影' })).toBeInTheDocument()
  })

  test('候補からの積読追加に失敗したら候補を残して再試行できる', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => '<rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><item><title>雪国</title><guid>book-1</guid><dc:creator>川端康成</dc:creator></item></channel></rss>',
    })
    await renderRegistrationApp()
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))
    const addButton = await screen.findByRole('button', { name: '雪国を追加' })
    failingMethod = 'POST'
    fireEvent.click(addButton)

    expect(await screen.findByRole('alert')).toHaveTextContent('登録できませんでした')
    expect(apiBooks).toEqual([])
    expect(addButton).toBeInTheDocument()
    fireEvent.click(addButton)
    expect(await screen.findByText('雪国 / 川端康成')).toBeInTheDocument()
    expect(apiBooks).toHaveLength(1)
  })

  test.each([
    ['殊能, 将之, 1964-2013', '殊能 将之'],
    ['山田, 太郎, 1950-', '山田 太郎'],
    ['山田, 太郎', '山田 太郎'],
    ['宮島未奈', '宮島未奈'],
    ['編集部, 出版社, 監修', '編集部, 出版社, 監修'],
  ])('NDLの著者表記 %s を検索候補と登録情報で %s にする', async (rawAuthor, expectedAuthor) => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => `
        <rss xmlns:dc="http://purl.org/dc/elements/1.1/">
          <channel><item>
            <title>雪国</title><guid>book-1</guid>
            <dc:creator>${rawAuthor}</dc:creator>
          </item></channel>
        </rss>`,
    })
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))
    const addButton = await screen.findByRole('button', { name: '雪国を追加' })
    expect(screen.getByText(expectedAuthor)).toBeInTheDocument()
    fireEvent.click(addButton)
    await screen.findByRole('listitem')
    expect(apiBooks[0].author).toBe(expectedAuthor)
  })

  test('手入力した著者名はNDL用の整形をしない', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: 'Smith, Adam' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    await screen.findByRole('listitem')
    expect(apiBooks[0].author).toBe('Smith, Adam')
  })

  test('積読に登録した書影は再表示後も残り、画像取得に失敗したら代替表示にする', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => `
        <rss xmlns:dc="http://purl.org/dc/elements/1.1/"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
          <channel><item>
            <title>雪国</title><guid>book-1</guid>
            <dc:creator>川端康成</dc:creator>
            <dc:identifier xsi:type="dcndl:ISBN">978-4-10-100101-2</dc:identifier>
          </item></channel>
        </rss>`,
    })
    const { unmount } = await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))
    fireEvent.click(await screen.findByRole('button', { name: '雪国を追加' }))

    const coverUrl = 'https://covers.openlibrary.org/b/isbn/9784101001012-S.jpg?default=false'
    const bookItem = await screen.findByRole('listitem')
    expect(apiBooks[0].coverUrl).toBe(coverUrl)
    expect(within(bookItem).getByRole('img', { name: '雪国の書影' })).toHaveAttribute('src', coverUrl)

    unmount()
    await renderApp()
    showBooks('積読')
    const restoredImage = within(screen.getByRole('listitem')).getByRole('img', { name: '雪国の書影' })
    expect(restoredImage).toHaveAttribute('src', coverUrl)
    fireEvent.error(restoredImage)
    expect(await within(screen.getByRole('listitem')).findByText('書影なし')).toBeInTheDocument()
  })

  test('著者のない候補は行内で補えるが、キャンセルすれば登録しない', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => `
        <rss xmlns:dc="http://purl.org/dc/elements/1.1/"
          xmlns:dcndl="http://ndl.go.jp/dcndl/terms/"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
          <channel><item>
            <title>雪国</title><guid>book-1</guid>
            <dc:identifier xsi:type="dcndl:ISBN">978-4-10-100101-2</dc:identifier>
          </item></channel>
        </rss>`,
    })
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))
    fireEvent.click(await screen.findByRole('button', { name: '雪国を追加' }))
    expect(screen.queryByRole('region', { name: '手入力で登録' })).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: '雪国の書影' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))

    expect(apiBooks).toEqual([])
    expect(screen.queryByRole('textbox', { name: '著者' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '雪国を追加' })).toBeInTheDocument()
  })

  test('著者のない候補に著者を補えば書影ごと登録できる', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => '<rss xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcndl="http://ndl.go.jp/dcndl/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><channel><item><title>雪国</title><guid>book-1</guid><dc:identifier xsi:type="dcndl:ISBN">9784101001012</dc:identifier></item></channel></rss>',
    })
    await renderRegistrationApp()
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))
    fireEvent.click(await screen.findByRole('button', { name: '雪国を追加' }))

    expect(screen.queryByRole('region', { name: '手入力で登録' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    fireEvent.click(screen.getByRole('button', { name: '追加' }))

    expect(await screen.findByText('雪国 / 川端康成')).toBeInTheDocument()
    expect(apiBooks[0].coverUrl).toBe('https://covers.openlibrary.org/b/isbn/9784101001012-S.jpg?default=false')
  })

  test('検索後に著者条件を変えると古い候補を消す', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => '<rss><channel><item><title>ペスト</title><guid>book-1</guid></item></channel></rss>',
    })
    await renderRegistrationApp()
    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: 'ペスト' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))
    await screen.findByRole('button', { name: 'ペストを追加' })

    fireEvent.change(screen.getByRole('textbox', { name: '検索する著者（任意）' }), { target: { value: 'カミュ' } })
    expect(screen.queryByRole('region', { name: '検索結果' })).not.toBeInTheDocument()
  })

  test('検索中はスピナーと状態を表示し、結果が届いたら消す', async () => {
    let resolveSearch
    searchFetch.mockImplementation(() => new Promise((resolve) => { resolveSearch = resolve }))
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    const loading = screen.getByRole('status')
    expect(loading).toHaveTextContent('検索中...')
    expect(loading.querySelector('.search-spinner')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: '検索' })).toBeDisabled()

    resolveSearch({ ok: true, text: async () => '<rss><channel><item><title>雪国</title><guid>book-1</guid></item></channel></rss>' })
    expect(await screen.findByRole('button', { name: '雪国を追加' })).toBeInTheDocument()
    expect(screen.queryByText('検索中...')).not.toBeInTheDocument()
  })

  test('雪国を検索したら無関係な題名を除き、完全一致を先に表示する', async () => {
    searchFetch.mockResolvedValue({
      ok: true,
      text: async () => `
        <rss><channel>
          <item><title>哀愁のムードサックス歌謡ベスト</title><guid>cd</guid></item>
          <item><title>雪国の文学</title><guid>related</guid></item>
          <item><title>雪国</title><guid>exact</guid></item>
        </channel></rss>`,
    })
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), {
      target: { value: '雪国' },
    })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    const results = await within(screen.getByRole('dialog', { name: '本を追加' })).findAllByRole('button', { name: /を追加$/ })
    expect(results.map((button) => button.getAttribute('aria-label')))
      .toEqual(['雪国を追加', '雪国の文学を追加'])
  })

  test('何者を検索したら先頭一致を途中一致より優先する', async () => {
    const fetchMock = searchFetch.mockResolvedValue({
      ok: true,
      text: async () => `
        <rss><channel>
          <item><title>彼は何者だったのか</title><guid>middle-1</guid></item>
          <item><title>あなたは何者か</title><guid>middle-2</guid></item>
          <item><title>何者になる</title><guid>prefix</guid></item>
          <item><title>何者</title><guid>exact</guid></item>
        </channel></rss>`,
    })
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), {
      target: { value: '何者' },
    })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    const results = await within(screen.getByRole('dialog', { name: '本を追加' })).findAllByRole('button', { name: /を追加$/ })
    expect(results.map((button) => button.getAttribute('aria-label')))
      .toEqual(['何者を追加', '何者になるを追加', '彼は何者だったのかを追加', 'あなたは何者かを追加'])
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('cnt')).toBe('50')
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.has('creator')).toBe(false)
  })

  test('著者が入力されていれば検索条件に含める', async () => {
    const fetchMock = searchFetch.mockResolvedValue({
      ok: true,
      text: async () => '<rss><channel><item><title>ペスト</title><guid>book-1</guid></item></channel></rss>',
    })
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: 'ペスト' } })
    fireEvent.change(screen.getByRole('textbox', { name: '検索する著者（任意）' }), { target: { value: ' カミュ ' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    expect(await screen.findByRole('button', { name: 'ペストを追加' })).toBeInTheDocument()
    const url = new URL(fetchMock.mock.calls[0][0])
    expect(url.searchParams.get('title')).toBe('ペスト')
    expect(url.searchParams.get('creator')).toBe('カミュ')
  })

  test('著者が空白だけなら検索条件に含めない', async () => {
    const fetchMock = searchFetch.mockResolvedValue({
      ok: true,
      text: async () => '<rss><channel></channel></rss>',
    })
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '検索する著者（任意）' }), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    expect(await screen.findByText('候補が見つかりませんでした')).toBeInTheDocument()
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.has('creator')).toBe(false)
  })

  test('検索に失敗したらエラーを表示する', async () => {
    searchFetch.mockRejectedValue(new Error('Network error'))
    await renderRegistrationApp()

    fireEvent.change(screen.getByRole('textbox', { name: '検索するタイトル' }), {
      target: { value: '銀河鉄道' },
    })
    fireEvent.click(screen.getByRole('button', { name: '検索' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('検索できませんでした')
  })

  test('一覧取得に失敗したら再試行できる', async () => {
    failingMethod = 'GET'
    await renderRegistrationApp()

    expect(screen.getByRole('alert')).toHaveTextContent('記録を読み込めませんでした')
    fireEvent.click(screen.getByRole('button', { name: '手入力で登録' }))
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: '追加' })).toBeEnabled()
  })

  test('登録に失敗したら入力を保ち、再試行でAPIに登録する', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    failingMethod = 'POST'

    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('登録できませんでした')
    expect(screen.getByRole('textbox', { name: '本のタイトル' })).toHaveValue('雪国')
    expect(apiBooks).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: '追加' }))
    expect(await screen.findByText('雪国 / 川端康成')).toBeInTheDocument()
    expect(apiBooks).toHaveLength(1)
    expect(localStorage.getItem('book-insight-books')).toBeNull()
  })

  test('登録エラーは閉じた後の一覧に表示せず、開き直した入力を保つ', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    failingMethod = 'POST'
    fireEvent.click(screen.getByRole('button', { name: '追加', exact: true }))
    expect(await screen.findByRole('alert')).toHaveTextContent('登録できませんでした')

    fireEvent.click(screen.getByRole('button', { name: '追加画面を閉じる' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    openRegistration()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '本のタイトル' })).toHaveValue('雪国')
  })

  test('一覧の削除エラーは追加画面に表示せず、一覧へ戻ると確認できる', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', status: 'read', rating: 3, readDate: null }])
    await renderApp()
    openBook('雪国')
    failingMethod = 'DELETE'
    deleteFromMenu(screen)
    expect(await screen.findByRole('alert')).toHaveTextContent('削除できませんでした')

    openRegistration()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '追加画面を閉じる' }))
    expect(screen.getByRole('alert')).toHaveTextContent('削除できませんでした')
  })

  test('保存中は追加画面の入力・切替・閉じる操作を抑止し、失敗後は読了入力を保つ', async () => {
    await renderManualApp()
    fireEvent.change(screen.getByRole('textbox', { name: '本のタイトル' }), { target: { value: '雪国' } })
    fireEvent.change(screen.getByRole('textbox', { name: '著者' }), { target: { value: '川端康成' } })
    const status = within(screen.getByRole('group', { name: '登録時の状態' }))
    fireEvent.click(status.getByRole('button', { name: '読了' }))
    const form = screen.getByRole('form', { name: '新しい本の読了記録' })
    fireEvent.change(within(form).getByRole('slider', { name: '評価' }), { target: { value: '5' } })
    fireEvent.change(within(form).getByRole('textbox', { name: '感想・メモ（任意）' }), { target: { value: '保存したいメモ' } })
    let rejectPost
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectPost = reject }))
    fireEvent.click(within(form).getByRole('button', { name: '追加', exact: true }))

    expect(status.getByRole('button', { name: '積読' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '検索に戻る' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '検索', exact: true })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '本のタイトル' })).toBeDisabled()
    expect(within(form).getByRole('slider', { name: '評価' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '追加画面を閉じる' })).toBeDisabled()
    const dialog = screen.getByRole('dialog', { name: '手入力で登録' })
    const savingCancel = new Event('cancel', { cancelable: true })
    fireEvent(dialog, savingCancel)
    expect(savingCancel.defaultPrevented).toBe(true)
    expect(dialog).toHaveAttribute('open')

    rejectPost(new Error('Temporary failure'))
    expect(await screen.findByRole('alert')).toHaveTextContent('登録できませんでした')
    expect(status.getByRole('button', { name: '積読' })).toBeEnabled()
    expect(within(form).getByRole('slider', { name: '評価' })).toHaveValue('5')
    expect(within(form).getByRole('textbox', { name: '感想・メモ（任意）' })).toHaveValue('保存したいメモ')

    const idleCancel = new Event('cancel', { cancelable: true })
    fireEvent(dialog, idleCancel)
    expect(idleCancel.defaultPrevented).toBe(false)
    fireEvent(dialog, new Event('close'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
  })

  test('更新に失敗したら元の本と編集フォームを保つ', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', coverUrl: null, status: 'unread' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    fireEvent.click(screen.getByRole('button', { name: '読了にする' }))
    failingMethod = 'PATCH'

    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('読了記録を保存できませんでした')
    expect(screen.getByRole('form', { name: '雪国の読了記録' })).toBeInTheDocument()
    expect(within(screen.getByRole('listitem')).queryByText('積読')).not.toBeInTheDocument()
    expect(apiBooks[0].status).toBe('unread')

    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(screen.getByText('3/5')).toBeInTheDocument())
  })

  test('削除に失敗したら本を残し、再試行で削除する', async () => {
    seedBooks([{ id: 1, title: '雪国', author: '川端康成', coverUrl: null, status: 'unread' }])
    await renderApp()
    showBooks('積読')
    openBook('雪国')
    failingMethod = 'DELETE'

    deleteFromMenu(screen)
    expect(await screen.findByRole('alert')).toHaveTextContent('削除できませんでした')
    expect(screen.getByText('雪国 / 川端康成')).toBeInTheDocument()
    expect(apiBooks).toHaveLength(1)

    deleteFromMenu(screen)
    await waitFor(() => expect(screen.queryByText('雪国 / 川端康成')).not.toBeInTheDocument())
    expect(apiBooks).toEqual([])
  })
})
