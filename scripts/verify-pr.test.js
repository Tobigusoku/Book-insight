// @vitest-environment node
import { EventEmitter } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { githubRepository, runReview, verifyPr, waitForCi } from './verify-pr.js'

vi.mock('node:child_process', () => ({ execFileSync: vi.fn(), spawn: vi.fn() }))

const commit = 'a'.repeat(40)
const ciRun = {
  name: 'CI', event: 'push', head_sha: commit, status: 'completed', conclusion: 'success',
  html_url: 'https://github.com/example/books/actions/runs/1',
}
let reviewer

function response(runs) {
  return { ok: true, json: async () => ({ workflow_runs: runs }) }
}

beforeEach(() => {
  reviewer = new EventEmitter()
  vi.mocked(spawn).mockReturnValue(reviewer)
  vi.mocked(execFileSync).mockImplementation((_command, args) => {
    if (args[0] === 'status') return ''
    if (args[0] === 'rev-parse') return commit
    if (args[0] === 'symbolic-ref') return 'work'
    if (args[0] === 'remote') return 'https://github.com/example/books.git'
    return ''
  })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response([ciRun])))
  vi.stubEnv('npm_execpath', '/path with spaces/npm-cli.js')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

test.each([
  'https://github.com/example/books.git',
  'https://user:password@github.com/example/books.git',
  'git@github.com:example/books.git',
  'ssh://git@github.com/example/books.git',
])('GitHubのoriginから認証情報を含まない名前を得る %s', (remote) => {
  expect(githubRepository(remote)).toBe('example/books')
})

test('GitHub以外のoriginを拒否する', () => {
  expect(() => githubRepository('https://example.com/owner/books.git')).toThrow('GitHub')
})

test('リポジトリ名が空のoriginを拒否する', () => {
  expect(() => githubRepository('https://github.com/owner/')).toThrow('GitHub')
})

test('mainブランチではfetchとpushを行わず終了する', async () => {
  const git = vi.mocked(execFileSync).getMockImplementation()
  vi.mocked(execFileSync).mockImplementation((command, args, options) => {
    if (args[0] === 'symbolic-ref') return 'main'
    return git(command, args, options)
  })
  await expect(verifyPr()).rejects.toThrow('作業ブランチ')
  expect(execFileSync.mock.calls.some(([, args]) => ['fetch', 'push'].includes(args[0]))).toBe(false)
  expect(spawn).not.toHaveBeenCalled()
})

test('npmをNodeで起動し、レビューの終了結果を返す', async () => {
  const review = runReview()
  expect(spawn).toHaveBeenCalledWith(process.execPath,
    ['/path with spaces/npm-cli.js', 'run', 'review:agy'], { stdio: 'inherit' })
  reviewer.emit('exit', 0)
  await expect(review).resolves.toBe(true)
})

test('レビューの起動失敗を成功として扱わない', async () => {
  const review = runReview()
  const assertion = expect(review).rejects.toThrow('launch failed')
  reviewer.emit('error', new Error('launch failed'))
  await assertion
})

test('CIとレビューを並行して開始し、両方を待つ', async () => {
  const verification = verifyPr()
  expect(spawn).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledOnce()
  expect(execFileSync).toHaveBeenCalledWith('git', ['push', 'origin', 'work'], { stdio: 'inherit' })
  reviewer.emit('exit', 0)
  await expect(verification).resolves.toBe(0)
})

test('未コミットの変更があればpush前に終了する', async () => {
  vi.mocked(execFileSync).mockReturnValue(' M src/App.jsx')
  await expect(verifyPr()).rejects.toThrow('コミット')
  expect(execFileSync).toHaveBeenCalledOnce()
  expect(spawn).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

test('確認中の作業ファイル変更を検出する', async () => {
  const git = vi.mocked(execFileSync).getMockImplementation()
  let statusReads = 0
  vi.mocked(execFileSync).mockImplementation((command, args, options) => {
    if (args[0] === 'status' && ++statusReads === 2) return ' M src/App.jsx'
    return git(command, args, options)
  })
  const verification = verifyPr()
  reviewer.emit('exit', 0)
  await expect(verification).rejects.toThrow('確認中に作業内容が変わりました')
})

test.each([
  { reviewCode: 1, conclusion: 'success' },
  { reviewCode: 0, conclusion: 'failure' },
  { reviewCode: 0, conclusion: 'cancelled' },
])('レビューまたはCIが成功しなければ失敗を返す %j', async ({ reviewCode, conclusion }) => {
  vi.mocked(fetch).mockResolvedValue(response([{ ...ciRun, conclusion }]))
  const verification = verifyPr()
  reviewer.emit('exit', reviewCode)
  await expect(verification).resolves.toBe(1)
})

test('対象のブランチとコミットのCIを取得する', async () => {
  await expect(waitForCi('example/books', 'feature/ui', commit)).resolves.toBe(true)
  const url = fetch.mock.calls[0][0]
  expect(url.hostname).toBe('api.github.com')
  expect(url.searchParams.get('branch')).toBe('feature/ui')
  expect(url.searchParams.get('head_sha')).toBe(commit)
})

test('同じコミットのpushとPRのCIが両方完了するまで待つ', async () => {
  vi.useFakeTimers()
  vi.mocked(fetch)
    .mockResolvedValueOnce(response([ciRun, { ...ciRun, event: 'pull_request', status: 'in_progress' }]))
    .mockResolvedValueOnce(response([ciRun, { ...ciRun, event: 'pull_request' }]))
  const waiting = waitForCi('example/books', 'work', commit)
  await vi.advanceTimersByTimeAsync(15_000)
  await expect(waiting).resolves.toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('pushが成功していてもPRのCIが失敗していれば失敗を返す', async () => {
  vi.mocked(fetch).mockResolvedValue(response([ciRun, { ...ciRun, event: 'pull_request', conclusion: 'failure' }]))
  await expect(waitForCi('example/books', 'work', commit)).resolves.toBe(false)
})

test('再実行で成功したCIを古い失敗で上書きしない', async () => {
  vi.mocked(fetch).mockResolvedValue(response([ciRun, { ...ciRun, conclusion: 'failure' }]))
  await expect(waitForCi('example/books', 'work', commit)).resolves.toBe(true)
})

test('別コミットのCIを成功と扱わず、実行開始から完了まで待つ', async () => {
  vi.useFakeTimers()
  vi.mocked(fetch)
    .mockResolvedValueOnce(response([{ ...ciRun, head_sha: 'b'.repeat(40) }]))
    .mockResolvedValueOnce(response([{ ...ciRun, status: 'in_progress', conclusion: null }]))
    .mockResolvedValueOnce(response([ciRun]))
  const waiting = waitForCi('example/books', 'work', commit)
  await vi.advanceTimersByTimeAsync(30_000)
  await expect(waiting).resolves.toBe(true)
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('CI取得エラーを報告する', async () => {
  vi.mocked(fetch).mockResolvedValue({ ok: false, status: 403 })
  await expect(waitForCi('example/books', 'work', commit)).rejects.toThrow('HTTP 403')
})

test('CI取得エラーでも起動済みレビューの完了を待って失敗を返す', async () => {
  vi.mocked(fetch).mockRejectedValue(new Error('network failed'))
  const verification = verifyPr()
  reviewer.emit('exit', 0)
  await expect(verification).resolves.toBe(1)
  expect(console.error).toHaveBeenCalledWith('network failed')
})

test('CIが完了しなければタイムアウトする', async () => {
  vi.useFakeTimers()
  vi.mocked(fetch).mockResolvedValue(response([]))
  const assertion = expect(waitForCi('example/books', 'work', commit)).rejects.toThrow('15分')
  await vi.advanceTimersByTimeAsync(15 * 60 * 1000)
  await assertion
})
