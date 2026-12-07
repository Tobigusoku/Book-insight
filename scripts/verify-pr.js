import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

export function githubRepository(remote) {
  const normalized = remote.startsWith('git@github.com:')
    ? `https://github.com/${remote.slice('git@github.com:'.length)}`
    : remote
  const url = new URL(normalized)
  const repository = url.pathname.replace(/^\//, '').replace(/\.git$/, '')
  const parts = repository.split('/')
  if (url.hostname !== 'github.com' || parts.length !== 2 || parts.some((part) => !part)) {
    throw new Error('originにGitHubのリポジトリを指定してください')
  }
  return repository
}

export async function runReview() {
  if (!process.env.npm_execpath) throw new Error('npm run verify:pr から実行してください')
  console.log('[review] Antigravityレビューを開始します')
  // npmのJSをNodeで起動すると、Windowsでもnpm.cmd用のシェルを経由せず実行できる。
  const child = spawn(process.execPath, [process.env.npm_execpath, 'run', 'review:agy'], {
    stdio: 'inherit',
  })
  const [code] = await once(child, 'exit')
  console.log(`[review] 終了コード ${code}`)
  return code === 0
}

export async function waitForCi(repository, branch, commit) {
  const url = new URL(`https://api.github.com/repos/${repository}/actions/runs`)
  url.searchParams.set('head_sha', commit)
  url.searchParams.set('branch', branch)
  url.searchParams.set('per_page', '10')
  const deadline = Date.now() + 15 * 60 * 1000

  while (Date.now() < deadline) {
    const response = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'book-insight-verify' },
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    })
    if (!response.ok) {
      throw new Error(`CIの取得に失敗しました（HTTP ${response.status}）。GitHubの権限・API制限を確認してください`)
    }
    const data = await response.json()
    if (!Array.isArray(data.workflow_runs)) throw new Error('CIの応答形式を確認できませんでした')
    // pushとPRの両方がある場合は両方を待ち、再実行はイベントごとの最新結果を見る。
    const latestByEvent = new Map()
    for (const run of data.workflow_runs) {
      if (run.name === 'CI' && run.head_sha === commit && !latestByEvent.has(run.event)) {
        latestByEvent.set(run.event, run)
      }
    }
    const runs = [...latestByEvent.values()]
    if (runs.length > 0 && runs.every((run) => run.status === 'completed')) {
      for (const run of runs) console.log(`[CI] ${run.event} ${run.conclusion} ${run.html_url}`)
      return runs.every((run) => run.conclusion === 'success')
    }
    const status = runs.map((run) => `${run.event} ${run.status}`).join(', ') || '実行開始待ち'
    console.log(`[CI] ${status}（${commit.slice(0, 7)}）`)
    await new Promise((resolve) => setTimeout(resolve, 15_000))
  }
  throw new Error('CIの完了待ちが15分を超えました。GitHub Actionsの実行状況を確認してください')
}

export async function verifyPr() {
  if (git(['status', '--porcelain'])) {
    throw new Error('変更をコミットしてから実行してください。CIとレビューで同じコミットを確認します')
  }
  const commit = git(['rev-parse', 'HEAD'])
  const branch = git(['symbolic-ref', '--short', 'HEAD'])
  if (branch === 'main') throw new Error('mainブランチではなく作業ブランチで実行してください')
  const repository = githubRepository(git(['remote', 'get-url', 'origin']))
  execFileSync('git', ['fetch', 'origin', 'main:refs/remotes/origin/main'], { stdio: 'inherit' })
  execFileSync('git', ['push', 'origin', branch], { stdio: 'inherit' })
  console.log(`対象コミット ${commit}`)

  const results = await Promise.allSettled([
    runReview(),
    waitForCi(repository, branch, commit),
  ])
  for (const result of results) {
    if (result.status === 'rejected') console.error(result.reason.message)
  }
  if (git(['rev-parse', 'HEAD']) !== commit || git(['status', '--porcelain'])) {
    throw new Error('確認中に作業内容が変わりました。変更を確認し、次のコミットで再実行してください')
  }
  const success = results.every((result) => result.status === 'fulfilled' && result.value)
  console.log('実装担当はレビュー本文とCI結果を確認し、妥当な指摘や失敗があれば修正後に再実行してください')
  return success ? 0 : 1
}
