import { useEffect, useRef, useState } from 'react'
import { createBook, getBooks, removeBook, updateBook } from './bookApi'
import { useAutoSave } from './useAutoSave'
import { getCoverIsbn, getGoogleBookCover } from './bookCoverApi'
import './App.css'

const dcNamespace = 'http://purl.org/dc/elements/1.1/'
const xsiNamespace = 'http://www.w3.org/2001/XMLSchema-instance'

function formatNdlAuthor(author) {
  if (!author) return ''

  const name = author.replace(/,\s*\d{4}-(?:\d{4})?\s*$/, '').trim()
  const parts = name.split(',').map((part) => part.trim())
  return parts.length === 2 && parts.every(Boolean) ? parts.join(' ') : name
}

function formatReadDate(readDate) {
  if (!readDate) return '読了時期：不明'
  if (!readDate.value) return '読了時期：未入力'
  if (readDate.precision === 'year') return `読了年：${readDate.value}年`
  const [year, month, day] = readDate.value.split('-')
  return `読了日：${year}年${Number(month)}月${Number(day)}日`
}

function BookCover({ book, fallback, onMissing, onFallbackError }) {
  const [failed, setFailed] = useState(false)
  const source = failed || fallback !== undefined ? fallback?.coverUrl : book.coverUrl

  if (!source) {
    const loading = failed && fallback === undefined && getCoverIsbn(book.coverUrl)
    return <span className="cover-placeholder">{loading ? '書影取得中…' : '書影なし'}</span>
  }

  return (
    <img
      src={source}
      alt={`${book.title}の書影`}
      onError={() => {
        if (fallback?.coverUrl) onFallbackError(book.coverUrl)
        else {
          setFailed(true)
          onMissing(book.coverUrl)
        }
      }}
    />
  )
}

function CoverAttribution({ cover }) {
  if (!cover?.coverUrl || !cover.infoUrl) return null
  return (
    <a className="cover-attribution" href={cover.infoUrl} target="_blank" rel="noopener noreferrer" aria-label="Google Booksで本の情報を見る">
      <img src="https://books.google.com/googlebooks/images/poweredby.png" alt="Powered by Google" />
    </a>
  )
}

function BookInfoForm({ book, onSave, onCancel, canSave = true }) {
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author || '')

  const saveBookInfo = (event) => {
    event.preventDefault()
    const bookTitle = title.trim()
    const bookAuthor = author.trim()
    if (!bookTitle || !bookAuthor) return

    onSave(book.id, { title: bookTitle, author: bookAuthor })
  }

  return (
    <form className="book-edit-form" aria-label={`${book.title}のタイトルと著者を編集`} onSubmit={saveBookInfo}>
      <label>
        本のタイトル
        <input type="text" value={title} onChange={(event) => setTitle(event.target.value)} required />
      </label>
      <label>
        著者
        <input type="text" value={author} onChange={(event) => setAuthor(event.target.value)} required />
      </label>
      <div className="book-edit-actions">
        <button type="submit" disabled={!canSave || !title.trim() || !author.trim()}>保存</button>
        <button type="button" onClick={onCancel} disabled={!canSave}>キャンセル</button>
      </div>
    </form>
  )
}

function AutoSaveStatus({ status, onRetry, errorMessage }) {
  if (status === 'invalid') return <p className="save-feedback" role="status">有効な読了時期を入力してください</p>
  if (status === 'error') return (
    <div className="save-feedback">
      <p role="alert">{errorMessage}</p>
      <p role="status">未保存の変更があります</p>
      <button type="button" onClick={onRetry}>再試行</button>
    </div>
  )
  return <p className="save-feedback" role="status">{status === 'saved' ? '保存済み' : status === 'saving' ? '保存中…' : '保存待ち…'}</p>
}

function MemoForm({ book, onSave, canSave = true, onChange, onPendingChange, saving }) {
  const [memo, setMemo] = useState(book.memo || '')
  const autoSave = useAutoSave({ enabled: true, id: book.id,
    details: { memo: memo.trim() }, savedDetails: { memo: book.memo || '' },
    saving, onSave, onPendingChange })

  return (
    <form className="book-edit-form" aria-label={`${book.title}のメモを編集`} onSubmit={(event) => event.preventDefault()}>
      <label>
        メモ（任意）
        <textarea value={memo} disabled={!canSave} onChange={(event) => {
          setMemo(event.target.value)
          onChange(event.target.value)
        }} />
      </label>
      <AutoSaveStatus status={autoSave.status} onRetry={autoSave.retry} errorMessage="メモを保存できませんでした" />
    </form>
  )
}

function ReadBookForm({ book, onSave, onCancel, isNew = false, canSave = true, inline = false, onPendingChange, saving }) {
  const today = new Date()
  const localToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const [rating, setRating] = useState(String(book.rating || 3))
  const [datePrecision, setDatePrecision] = useState(
    book.status === 'read' ? book.readDate?.precision || 'unknown' : 'day',
  )
  const [readDay, setReadDay] = useState(
    book.readDate?.precision === 'day' ? book.readDate.value : localToday,
  )
  const [readYear, setReadYear] = useState(
    book.readDate?.precision === 'year' ? book.readDate.value : String(today.getFullYear()),
  )
  const [memo, setMemo] = useState(book.memo || '')

  const readDate = datePrecision === 'day'
    ? { precision: 'day', value: readDay }
    : datePrecision === 'year'
      ? { precision: 'year', value: readYear }
      : null
  const valid = (datePrecision !== 'day' || (/^\d{4}-\d{2}-\d{2}$/.test(readDay) && !readDay.startsWith('0000-')))
    && (datePrecision !== 'year' || (/^\d{4}$/.test(readYear) && Number(readYear) > 0))
  const autoSave = useAutoSave({ enabled: inline, id: book.id,
    details: { rating: Number(rating), readDate, memo: memo.trim() },
    savedDetails: { rating: book.rating, readDate: book.readDate ?? null, memo: book.memo || '' },
    valid, saving, onSave, onPendingChange: onPendingChange || ignorePendingChange })

  const saveReadBook = (event) => {
    event.preventDefault()
    if (!canSave || inline || !valid) return

    onSave(book.id, { rating: Number(rating), readDate, memo: memo.trim() })
  }

  const dateFields = (
    <>
      <label>
        読了時期
        <select value={datePrecision} onChange={(event) => setDatePrecision(event.target.value)}>
          <option value="day">年月日</option>
          <option value="year">年のみ</option>
          <option value="unknown">不明</option>
        </select>
      </label>
      {datePrecision === 'day' && (
        <label>
          読了日
          <span className="date-picker">
            <span aria-hidden="true">{readDay ? formatReadDate({ precision: 'day', value: readDay }).replace('読了日：', '') : '日付を選ぶ'}</span>
            <input type="date" aria-label="読了日" min="0001-01-01" max="9999-12-31" value={readDay} onChange={(event) => setReadDay(event.target.value)} required />
          </span>
        </label>
      )}
      {datePrecision === 'year' && (
        <label>
          読了年
          <input type="text" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={readYear} onChange={(event) => setReadYear(event.target.value)} required />
        </label>
      )}
    </>
  )

  return (
    <form className="book-edit-form" aria-label={isNew ? '新しい本の読了記録' : `${book.title}の読了記録${book.status === 'read' ? 'を編集' : ''}`} onSubmit={saveReadBook}>
      <label>
        評価
        <span className="rating-control">
          <input type="range" aria-label="評価" min="1" max="5" step="1" value={rating} aria-valuetext={`${rating} / 5`} onChange={(event) => setRating(event.target.value)} />
          <output aria-label="評価の点数">{rating}/5</output>
        </span>
      </label>
      <p className="read-date">{formatReadDate(readDate)}</p>
      {inline ? (
        <details className="read-date-options">
          <summary>読了時期を変更</summary>
          <div>{dateFields}</div>
        </details>
      ) : dateFields}
      <label>
        感想・メモ（任意）
        <textarea value={memo} onChange={(event) => setMemo(event.target.value)} />
      </label>
      {!inline && !valid && <AutoSaveStatus status="invalid" />}
      {inline ? <AutoSaveStatus status={autoSave.status} onRetry={autoSave.retry} errorMessage="読了記録を保存できませんでした" /> : (
        <div className="book-edit-actions">
          <button type="submit" disabled={!canSave || !valid}>{isNew ? '追加' : '保存'}</button>
          <button type="button" onClick={onCancel} disabled={Boolean(saving)}>キャンセル</button>
        </div>
      )}
    </form>
  )
}

function ignorePendingChange() {}

function App() {
  const [registrationOpen, setRegistrationOpen] = useState(false)
  const registrationDialog = useRef(null)
  const [searchTitle, setSearchTitle] = useState('')
  const [searchAuthor, setSearchAuthor] = useState('')
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [manualEntryOpen, setManualEntryOpen] = useState(false)
  const [registrationStatus, setRegistrationStatus] = useState('unread')
  const [unreadMemo, setUnreadMemo] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchStatus, setSearchStatus] = useState('idle')
  const [registeringBookKey, setRegisteringBookKey] = useState(null)
  const [candidateAuthor, setCandidateAuthor] = useState('')
  const [expandedBookId, setExpandedBookId] = useState(null)
  const [readingBookId, setReadingBookId] = useState(null)
  const [editingInfoBookId, setEditingInfoBookId] = useState(null)
  const [memoDraft, setMemoDraft] = useState(null)
  const [books, setBooks] = useState([])
  const [googleCovers, setGoogleCovers] = useState({})
  const [bookFilter, setBookFilter] = useState('read')
  const [bookStatus, setBookStatus] = useState('loading')
  const [bookError, setBookError] = useState('')
  const [registrationError, setRegistrationError] = useState('')
  const [saving, setSaving] = useState(false)
  const [autoSavePending, setAutoSavePending] = useState(false)
  const interactionLocked = saving || autoSavePending
  const [reloadBooks, setReloadBooks] = useState(0)
  const latestSearch = useRef(0)

  const resolveMissingCover = async (coverUrl) => {
    const isbn = getCoverIsbn(coverUrl)
    if (!isbn || Object.hasOwn(googleCovers, coverUrl)) return
    try {
      const cover = await getGoogleBookCover(isbn)
      setGoogleCovers((current) => ({ ...current, [coverUrl]: cover }))
    } catch {
      setGoogleCovers((current) => ({ ...current, [coverUrl]: null }))
    }
  }
  const markCoverUnavailable = (coverUrl) => {
    setGoogleCovers((current) => ({ ...current, [coverUrl]: null }))
  }
  const visibleBooks = books
    .filter((book) => book.status === bookFilter)
    .sort((a, b) => {
      if (bookFilter === 'unread') return b.id - a.id
      const aDate = a.readDate?.value ?? ''
      const bDate = b.readDate?.value ?? ''
      if (aDate !== bDate) return aDate < bDate ? 1 : -1
      return b.id - a.id
    })

  useEffect(() => {
    const dialog = registrationDialog.current
    if (!registrationOpen) {
      if (dialog.open) dialog.close()
      return
    }

    dialog.showModal()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [registrationOpen])

  useEffect(() => {
    let active = true
    getBooks()
      .then((result) => {
        if (!active) return
        setBooks(result)
        setBookStatus('ready')
      })
      .catch(() => {
        if (active) setBookStatus('error')
      })
    return () => { active = false }
  }, [reloadBooks])

  const invalidateSearch = () => {
    latestSearch.current += 1
    setSearchResults([])
    setSearchStatus('idle')
    setRegisteringBookKey(null)
  }

  const updateSearchTitle = (event) => {
    setSearchTitle(event.target.value)
    invalidateSearch()
  }

  const updateSearchAuthor = (event) => {
    setSearchAuthor(event.target.value)
    invalidateSearch()
  }

  const searchBooks = async () => {
    const query = searchTitle.trim()
    const authorQuery = searchAuthor.trim()
    if (!query || manualEntryOpen) return

    const searchId = ++latestSearch.current
    const url = new URL('https://ndlsearch.ndl.go.jp/api/opensearch')
    url.searchParams.set('title', query)
    if (authorQuery) url.searchParams.set('creator', authorQuery)
    url.searchParams.set('cnt', '50')
    url.searchParams.set('dpid', 'iss-ndl-opac')
    url.searchParams.set('mediatype', 'books')

    setSearchResults([])
    setSearchStatus('loading')
    setRegisteringBookKey(null)

    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error('Book search failed')

      const xml = new DOMParser().parseFromString(await response.text(), 'application/xml')
      if (xml.querySelector('parsererror, error')) throw new Error('Invalid search response')
      if (searchId !== latestSearch.current) return

      const titleMatchRank = (book) => {
        if (book.title === query) return 0
        if (book.title.startsWith(query)) return 1
        return 2
      }

      const results = Array.from(xml.getElementsByTagName('item'), (item) => {
        const isbnElement = Array.from(item.getElementsByTagNameNS(dcNamespace, 'identifier'))
          .find((element) => element.getAttributeNS(xsiNamespace, 'type') === 'dcndl:ISBN')
        const isbn = isbnElement?.textContent.trim().replaceAll('-', '')

        return {
          key: item.getElementsByTagName('guid')[0]?.textContent.trim(),
          title: item.getElementsByTagName('title')[0]?.textContent.trim(),
          author: formatNdlAuthor(item.getElementsByTagNameNS(dcNamespace, 'creator')[0]?.textContent.trim()),
          publisher: item.getElementsByTagNameNS(dcNamespace, 'publisher')[0]?.textContent.trim(),
          coverUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-S.jpg?default=false` : null,
        }
      })
        .filter((book) => book.key && book.title?.includes(query))
        .sort((a, b) => titleMatchRank(a) - titleMatchRank(b))
        .slice(0, 5)
      setSearchResults(results)
      setSearchStatus(results.length > 0 ? 'success' : 'empty')
    } catch {
      if (searchId === latestSearch.current) setSearchStatus('error')
    }
  }

  const startManualEntry = () => {
    invalidateSearch()
    setManualEntryOpen(true)
    setTitle(searchTitle)
    setAuthor(searchAuthor)
    setUnreadMemo('')
    setRegisteringBookKey(null)
  }

  const toggleBookDetails = (id) => {
    if (interactionLocked) return
    setExpandedBookId((current) => current === id ? null : id)
    setReadingBookId(null)
    setEditingInfoBookId(null)
    setMemoDraft(null)
  }

  const changeBookFilter = (status) => {
    if (interactionLocked || status === bookFilter) return
    setBookFilter(status)
    setExpandedBookId(null)
    setReadingBookId(null)
    setEditingInfoBookId(null)
    setMemoDraft(null)
  }

  const addBook = async (book, readDetails, unreadMemoText = '') => {
    const bookTitle = book.title?.trim()
    const bookAuthor = book.author?.trim()

    if (!bookTitle || !bookAuthor || saving || bookStatus !== 'ready') return
    if (readDetails && !window.confirm(`「${bookTitle}」を読了として追加しますか？`)) return

    const input = {
      title: bookTitle,
      author: bookAuthor,
      coverUrl: book.coverUrl || null,
      ...(readDetails || { memo: unreadMemoText.trim() }),
      status: readDetails ? 'read' : 'unread',
    }

    setSaving(true)
    setRegistrationError('')
    try {
      const newBook = await createBook(input)
      setBookError('')
      setBookFilter(newBook.status)
      setBooks([])
      setBookStatus('loading')
      setExpandedBookId(newBook.id)
      setReadingBookId(null)
      setEditingInfoBookId(null)
      setMemoDraft(null)
      setSearchTitle('')
      setSearchAuthor('')
      setTitle('')
      setAuthor('')
      setManualEntryOpen(false)
      setRegistrationStatus('unread')
      setUnreadMemo('')
      setRegisteringBookKey(null)
      setCandidateAuthor('')
      latestSearch.current += 1
      setSearchResults([])
      setSearchStatus('idle')
      try {
        setBooks(await getBooks())
        setBookStatus('ready')
      } catch {
        setBookError('登録は完了しましたが一覧を読み込めませんでした。再読み込みしてください')
        setBookStatus('error')
      }
      setRegistrationOpen(false)
    } catch {
      setRegistrationError('登録できませんでした。もう一度お試しください')
    } finally {
      setSaving(false)
    }
  }

  const deleteBook = async (id) => {
    if (saving || bookStatus !== 'ready') return
    const book = books.find((item) => item.id === id)
    if (!window.confirm(`「${book.title}」を削除しますか？この操作は取り消せません。`)) return
    setSaving(true)
    setBookError('')
    try {
      await removeBook(id)
      setBooks((current) => current.filter((book) => book.id !== id))
      setExpandedBookId((current) => current === id ? null : current)
      setReadingBookId((current) => current === id ? null : current)
      setEditingInfoBookId((current) => current === id ? null : current)
      setMemoDraft(null)
    } catch {
      setBookError('削除できませんでした。もう一度お試しください')
    } finally {
      setSaving(false)
    }
  }

  const completeBook = async (id, details) => {
    if (saving || bookStatus !== 'ready') return false
    const book = books.find((item) => item.id === id)
    if (book.status === 'unread' && !window.confirm(`「${book.title}」を読了にしますか？`)) return false
    setSaving(true)
    setBookError('')
    try {
      const updated = await updateBook(id, { ...details, status: 'read' })
      setBooks((current) => current.map((book) => book.id === id ? updated : book))
      setBookFilter('read')
      setReadingBookId(null)
      setMemoDraft(null)
      return true
    } catch {
      if (book.status === 'unread') setBookError('読了記録を保存できませんでした。もう一度お試しください')
      return false
    } finally {
      setSaving(false)
    }
  }

  const updateBookInfo = async (id, info) => {
    if (saving || bookStatus !== 'ready') return
    setSaving(true)
    setBookError('')
    try {
      const updated = await updateBook(id, info)
      setBooks((current) => current.map((book) => book.id === id ? updated : book))
      setEditingInfoBookId(null)
    } catch {
      setBookError('本の情報を保存できませんでした。もう一度お試しください')
    } finally {
      setSaving(false)
    }
  }

  const updateBookMemo = async (id, details) => {
    if (saving || bookStatus !== 'ready') return false
    setSaving(true)
    setBookError('')
    try {
      const updated = await updateBook(id, details)
      setBooks((current) => current.map((book) => book.id === id ? updated : book))
      setMemoDraft(null)
      return true
    } catch {
      return false
    } finally {
      setSaving(false)
    }
  }

  const bookFeedback = (
    <>
      {bookStatus === 'loading' && <p role="status">記録を読み込み中...</p>}
      {bookStatus === 'error' && (
        <div>
          <p role="alert">{bookError || '記録を読み込めませんでした。APIサーバーを確認してください'}</p>
          <button type="button" onClick={() => {
            setBookError('')
            setBookStatus('loading')
            setReloadBooks((count) => count + 1)
          }}>再読み込み</button>
        </div>
      )}
    </>
  )

  return (
    <main className="app">
      <header className="app-header">
        <h1>Book Insight</h1>
        <button className="add-book-button" type="button" aria-label="本を追加" disabled={interactionLocked} onClick={() => {
          setRegistrationError('')
          setSearchTitle('')
          setSearchAuthor('')
          invalidateSearch()
          setRegistrationOpen(true)
        }}>
          <span aria-hidden="true">＋</span> 追加
        </button>
      </header>

      <dialog
        className="registration-dialog"
        ref={registrationDialog}
        aria-labelledby="registration-heading"
        onClose={() => setRegistrationOpen(false)}
        onCancel={(event) => { if (saving) event.preventDefault() }}
      >
        <div className="registration-header">
          <h2 id="registration-heading">{manualEntryOpen ? '手入力で登録' : '本を追加'}</h2>
          <button className="dialog-close" type="button" aria-label="追加画面を閉じる" disabled={saving} onClick={() => setRegistrationOpen(false)}><span className="close-icon" aria-hidden="true" /></button>
        </div>
        {registrationOpen && bookFeedback}
        {registrationError && <p role="alert">{registrationError}</p>}

        <fieldset className="registration-fields" disabled={saving}>
          {!manualEntryOpen && <div className="book-form">
            <label htmlFor="search-title">検索するタイトル</label>
            <input
              id="search-title"
              type="text"
              value={searchTitle}
              onChange={updateSearchTitle}
            />
            <label htmlFor="search-author">検索する著者（任意）</label>
            <input
              id="search-author"
              type="text"
              value={searchAuthor}
              onChange={updateSearchAuthor}
            />
            <div className="book-form-actions">
              <button type="button" onClick={searchBooks} disabled={!searchTitle.trim() || searchStatus === 'loading'}>検索</button>
              <button type="button" onClick={startManualEntry}>手入力で登録</button>
            </div>
          </div>}
          {manualEntryOpen && <button className="back-to-search" type="button" onClick={() => setManualEntryOpen(false)}>検索に戻る</button>}
          <div className="registration-mode">
            <span>追加する状態</span>
            <div className="registration-status" role="group" aria-label="登録時の状態">
              <button type="button" aria-pressed={registrationStatus === 'unread'} onClick={() => {
                setRegistrationStatus('unread')
                setRegisteringBookKey(null)
              }}>
                積読
              </button>
              <button type="button" aria-pressed={registrationStatus === 'read'} onClick={() => {
                setRegistrationStatus('read')
                setRegisteringBookKey(null)
              }}>
                読了
              </button>
            </div>
          </div>

          {manualEntryOpen && (
            <section className="manual-entry" aria-label="手入力で登録">
              <label htmlFor="book-title">本のタイトル</label>
              <input id="book-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} />
              <label htmlFor="book-author">著者</label>
              <input id="book-author" type="text" value={author} onChange={(event) => setAuthor(event.target.value)} />
              {registrationStatus === 'unread' ? (
                <>
                  <label htmlFor="unread-memo">メモ（任意）</label>
                  <textarea id="unread-memo" value={unreadMemo} onChange={(event) => setUnreadMemo(event.target.value)} />
                  <button type="button" onClick={() => addBook({ title, author }, null, unreadMemo)} disabled={!title.trim() || !author.trim() || saving || bookStatus !== 'ready'}>追加</button>
                </>
              ) : (
                <ReadBookForm
                  book={{ title, status: 'unread' }}
                  onSave={(_id, details) => addBook({ title, author }, details)}
                  onCancel={() => setRegistrationStatus('unread')}
                  isNew
                  saving={saving}
                  canSave={Boolean(title.trim() && author.trim() && !saving && bookStatus === 'ready')}
                />
              )}
            </section>
          )}

          {!manualEntryOpen && searchStatus !== 'idle' && (
            <section className="search-results" aria-label="検索結果">
              <h2>検索結果</h2>
              {searchStatus === 'loading' && (
                <p className="search-loading" role="status">
                  <span className="search-spinner" aria-hidden="true" />
                  検索中...
                </p>
              )}
              {searchStatus === 'empty' && <p role="status">候補が見つかりませんでした</p>}
              {searchStatus === 'error' && <p role="alert">検索できませんでした。もう一度お試しください</p>}
              {searchStatus === 'success' && (
                <ul>
                  {searchResults.map((book) => (
                    <li key={book.key}>
                      <BookCover key={book.coverUrl} book={book} fallback={googleCovers[book.coverUrl]} onMissing={resolveMissingCover} onFallbackError={markCoverUnavailable} />
                      <div>
                        <h3>{book.title}</h3>
                        {book.author && <p>{book.author}</p>}
                        {book.publisher && <p className="book-publisher">{book.publisher}</p>}
                      </div>
                      <button type="button" disabled={saving || bookStatus !== 'ready'} onClick={() => {
                        if (!book.author || registrationStatus === 'read') {
                          setRegisteringBookKey(book.key)
                          setCandidateAuthor('')
                        } else {
                          addBook(book)
                        }
                      }} aria-label={`${book.title}${book.publisher ? `（${book.publisher}）` : ''}を追加`}>
                        追加
                      </button>
                      <CoverAttribution cover={googleCovers[book.coverUrl]} />
                      {registeringBookKey === book.key && (
                        <div className="candidate-registration">
                          {!book.author && (
                            <label>
                              著者
                              <input type="text" value={candidateAuthor} onChange={(event) => setCandidateAuthor(event.target.value)} />
                            </label>
                          )}
                          {registrationStatus === 'read' ? (
                            <ReadBookForm
                              book={{ ...book, status: 'unread' }}
                              onSave={(_id, details) => addBook({ ...book, author: book.author || candidateAuthor }, details)}
                              onCancel={() => setRegisteringBookKey(null)}
                              isNew
                              saving={saving}
                              canSave={Boolean((book.author || candidateAuthor.trim()) && !saving && bookStatus === 'ready')}
                            />
                          ) : (
                            <div className="book-edit-actions">
                              <button type="button" onClick={() => addBook({ ...book, author: candidateAuthor })} disabled={!candidateAuthor.trim() || saving || bookStatus !== 'ready'}>追加</button>
                              <button type="button" onClick={() => setRegisteringBookKey(null)} disabled={saving}>キャンセル</button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

        </fieldset>
      </dialog>

      <section className="book-list" aria-label="本の一覧">
        <div className="book-list-filters" role="group" aria-label="本の表示">
          <button type="button" disabled={interactionLocked} aria-pressed={bookFilter === 'read'} onClick={() => changeBookFilter('read')}>読了</button>
          <button type="button" disabled={interactionLocked} aria-pressed={bookFilter === 'unread'} onClick={() => changeBookFilter('unread')}>積読</button>
        </div>
        {!registrationOpen && bookFeedback}
        {!registrationOpen && bookError && bookStatus !== 'error' && <p role="alert">{bookError}</p>}
        {bookStatus === 'ready' && visibleBooks.length === 0 && <p>表示する本がありません</p>}
        <ul>
          {visibleBooks.map((book) => (
            <li key={book.id}>
              <button
                type="button"
                className="book-summary"
                aria-expanded={expandedBookId === book.id}
                aria-label={`${book.title}の詳細を${expandedBookId === book.id ? '閉じる' : '開く'}`}
                onClick={() => toggleBookDetails(book.id)}
                disabled={interactionLocked}
              >
                <BookCover key={book.coverUrl} book={book} fallback={googleCovers[book.coverUrl]} onMissing={resolveMissingCover} onFallbackError={markCoverUnavailable} />
                <span className="book-summary-title">{book.author ? `${book.title} / ${book.author}` : book.title}</span>
                <span className="book-summary-icon" aria-hidden="true">{expandedBookId === book.id ? '−' : '+'}</span>
              </button>
              <CoverAttribution cover={googleCovers[book.coverUrl]} />
              {expandedBookId === book.id && (
                <fieldset className="book-details" disabled={saving && !autoSavePending}>
                  <details className="book-options">
                    <summary aria-label={`${book.title}の操作`} title="本の操作" aria-disabled={interactionLocked} onClick={(event) => {
                      if (interactionLocked) event.preventDefault()
                    }}><span className="more-icon" aria-hidden="true"><span /><span /><span /></span></summary>
                    <div className="book-options-list">
                      <button type="button" disabled={interactionLocked} onClick={(event) => {
                        event.currentTarget.closest('details').open = false
                        setReadingBookId(null)
                        setMemoDraft(null)
                        setEditingInfoBookId(book.id)
                      }}>本の情報を編集</button>
                      <button type="button" onClick={(event) => {
                        event.currentTarget.closest('details').open = false
                        deleteBook(book.id)
                      }} disabled={interactionLocked}>削除</button>
                    </div>
                  </details>
                  {editingInfoBookId === book.id && (
                    <BookInfoForm book={book} onSave={updateBookInfo} onCancel={() => setEditingInfoBookId(null)} canSave={!saving} />
                  )}
                  {book.status === 'unread' && readingBookId !== book.id && editingInfoBookId !== book.id && (
                    <MemoForm key={book.id} book={book} onSave={updateBookMemo} onChange={(value) => setMemoDraft({ id: book.id, value })} canSave={!saving || autoSavePending} saving={saving} onPendingChange={setAutoSavePending} />
                  )}
                  {editingInfoBookId !== book.id && (book.status === 'read' || readingBookId === book.id) && (
                    <ReadBookForm key={`${book.id}:${book.status}`} inline={book.status === 'read'} book={memoDraft?.id === book.id ? { ...book, memo: memoDraft.value } : book} onSave={completeBook} onCancel={() => {
                      setReadingBookId(null)
                      setMemoDraft(null)
                    }} canSave={!saving || autoSavePending} saving={saving} onPendingChange={setAutoSavePending} />
                  )}
                  <div className="book-detail-actions">
                    {book.status === 'unread' && readingBookId !== book.id && editingInfoBookId !== book.id && (
                      <button type="button" disabled={interactionLocked} onClick={() => {
                        setEditingInfoBookId(null)
                        setReadingBookId(book.id)
                      }}>読了にする</button>
                    )}
                  </div>
                </fieldset>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}

export default App
