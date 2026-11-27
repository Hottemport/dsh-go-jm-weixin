// 微信 JM 命令桥 · dsh-go 原生插件
// 自包含：Python sidecar 就在包内的 bot/ 里，不依赖机器上另外装的脚本目录。
import { execFile, spawn } from 'node:child_process'
import { existsSync, openSync } from 'node:fs'
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)

const PKG_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BOT_DIR = process.env.JM_BOT_DIR || join(PKG_ROOT, 'bot')
const HOME = process.env.HOME || '/root'
const ROOT = process.env.JM_ROOT || join(HOME, 'JM_Downloads')
const SHARE_DIR = process.env.JM_SHARE_DIR || '/sdcard/Download/DSH-JM-Download'
const STATE_DIR = process.env.JM_STATE_DIR || join(HOME, '.jm-weixin')
const LOG_PATH = process.env.JM_BOT_LOG || join(STATE_DIR, 'bot.log')
const PID_PATH = join(STATE_DIR, 'bot.pid')
const ACCOUNTS_DIR = process.env.JM_ACCOUNTS_DIR || join(HOME, '.dsh/weixin/accounts')
const PYTHON = process.env.JM_PYTHON || 'python3'

const OPTION_YML = `log: true
client:
  impl: html
  retry_times: 10
download:
  cache: true
  image:
    decode: true
    suffix: .jpg
  threading:
    image: 30
    photo: 8
dir_rule:
  base_dir: ${ROOT}/
  rule: Bd / Aid
`

async function readPid() {
  try {
    const pid = (await readFile(PID_PATH, 'utf8')).trim()
    if (!/^\d+$/.test(pid)) return null
    const cmd = await readFile(`/proc/${pid}/cmdline`, 'utf8')
    return cmd.includes('weixin_bot.py') ? pid : null
  } catch {
    return null
  }
}

async function ensureOption() {
  const file = join(ROOT, 'option.yml')
  if (existsSync(file)) return
  await mkdir(ROOT, { recursive: true })
  await writeFile(file, OPTION_YML, 'utf8')
}

async function checkDeps() {
  const probe = 'import jmcomic, PIL, segno\nfrom Crypto.Cipher import AES'
  try {
    await run(PYTHON, ['-c', probe], { timeout: 20000 })
    return { ok: true, missing: [] }
  } catch (err) {
    const text = String((err && (err.stderr || err.message)) || '')
    const missing = ['jmcomic', 'Pillow', 'pycryptodome', 'segno'].filter((m) => {
      const key = m.toLowerCase().split('-')[0]
      return text.toLowerCase().includes(key) || /ModuleNotFoundError/.test(text)
    })
    return { ok: false, missing: missing.length ? missing : ['jmcomic', 'Pillow', 'pycryptodome', 'segno'] }
  }
}

async function installDeps() {
  await run(PYTHON, [
    '-m', 'pip', 'install', '--quiet', '--disable-pip-version-check',
    '--break-system-packages', 'jmcomic', 'Pillow', 'pycryptodome', 'segno',
  ], { timeout: 300000 })
}

async function accountName() {
  try {
    const files = (await readdir(ACCOUNTS_DIR)).filter((f) => f.endsWith('.json'))
    return files.length ? files[0].replace(/\.json$/, '') : ''
  } catch {
    return ''
  }
}

function mb(bytes) {
  return `${(bytes / 1048576).toFixed(1)} MB`
}

async function recentPdfs(limit = 5) {
  try {
    const names = (await readdir(SHARE_DIR)).filter((n) => n.toLowerCase().endsWith('.pdf'))
    const rows = await Promise.all(
      names.map(async (n) => {
        const st = await stat(`${SHARE_DIR}/${n}`)
        return { n, mtime: st.mtimeMs, size: st.size }
      }),
    )
    return rows
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit)
      .map((r) => ({
        title: r.n,
        subtitle: `${new Date(r.mtime).toLocaleString('zh-CN', { hour12: false })} · ${mb(r.size)}`,
      }))
  } catch {
    return []
  }
}

async function tailLog(lines = 3) {
  try {
    const text = await readFile(LOG_PATH, 'utf8')
    return text.trim().split('\n').slice(-lines).join('\n').slice(0, 400)
  } catch {
    return ''
  }
}

async function startBot() {
  if (await readPid()) return { started: false, reason: 'already-running' }
  await checkDeps().then((d) => {
    if (!d.ok) throw new Error(`缺少 Python 依赖：${d.missing.join(', ')}`)
  })
  await ensureOption()
  await mkdir(STATE_DIR, { recursive: true })
  const fd = openSync(LOG_PATH, 'a')
  const child = spawn(PYTHON, [join(BOT_DIR, 'weixin_bot.py'), '--serve', '--root', ROOT], {
    detached: true,
    stdio: ['ignore', fd, fd],
    env: {
      ...process.env,
      JM_ROOT: ROOT,
      JM_SHARE_DIR: SHARE_DIR,
      JM_BOT_LOG: LOG_PATH,
      JM_BOT_STATE: join(STATE_DIR, 'bot-state.json'),
      TZ: 'UTC-8',
      PYTHONIOENCODING: 'utf-8',
    },
  })
  child.unref()
  await writeFile(PID_PATH, String(child.pid), 'utf8')
  return { started: true, pid: child.pid }
}

async function stopBot() {
  const pid = await readPid()
  if (!pid) return false
  try {
    process.kill(Number(pid), 'SIGTERM')
  } catch {
    return false
  }
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 250))
    if (!(await readPid())) break
  }
  return true
}

async function snapshot(locale) {
  const zh = !String(locale).startsWith('en')
  const pid = await readPid()
  const recent = await recentPdfs()
  return {
    state: pid ? (zh ? `运行中 · pid ${pid}` : `Running · pid ${pid}`) : zh ? '已停止' : 'Stopped',
    account: (await accountName()) || (zh ? '未绑定微信' : 'Not bound'),
    shareDir: existsSync(SHARE_DIR) ? SHARE_DIR : zh ? '未找到' : 'missing',
    last: recent.length ? recent[0].title.replace(/\.pdf$/, '') : zh ? '还没有下载' : 'nothing yet',
    root: ROOT,
    recent,
    logTail: await tailLog(),
  }
}

async function ensureStarted() {
  if (!existsSync('/etc/dsh-app/runtime.json')) return
  if (await readPid()) return
  try {
    await startBot()
    console.log('[local-jm-weixin] sidecar 已自动拉起')
  } catch (err) {
    console.error('[local-jm-weixin] sidecar 自动启动失败:', err && err.message)
  }
}

export const name = 'dsh-go-jm-weixin'

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.panel('jm', {
      view: (scope, caps) => {
        const zh = !String(caps.locale).startsWith('en')
        return {
          type: 'stack',
          title: zh ? '微信 JM' : 'WeChat JM',
          children: [
            {
              type: 'keyValue',
              items: [
                [zh ? '状态' : 'Status', { $: 'data.state' }],
                [zh ? '账号' : 'Account', { $: 'data.account' }],
                [zh ? '共享目录' : 'Folder', { $: 'data.shareDir' }],
                [zh ? '库目录' : 'Library', { $: 'data.root' }],
                [zh ? '最近一笔' : 'Last', { $: 'data.last' }],
              ],
            },
            { type: 'text', text: zh ? '最近下载' : 'Recent downloads' },
            { type: 'list', items: { $: 'data.recent' } },
            {
              type: 'actions',
              items: [
                { label: zh ? '启动' : 'Start', action: 'start', style: 'primary' },
                { label: zh ? '停止' : 'Stop', action: 'stop' },
                { label: zh ? '装依赖' : 'Deps', action: 'deps' },
                { label: zh ? '刷新' : 'Refresh', action: 'refresh' },
              ],
            },
            { type: 'text', text: { $: 'data.logTail' }, tone: 'muted' },
          ],
        }
      },
      data: (scope, emit, caps) => {
        let stopped = false
        const tick = async () => {
          const data = await snapshot(caps.locale)
          if (!stopped) emit(data)
        }
        tick()
        const timer = setInterval(tick, 15000)
        return () => {
          stopped = true
          clearInterval(timer)
        }
      },
      actions: {
        start: async (scope, event) => {
          const zh = !String(event.locale).startsWith('en')
          try {
            const r = await startBot()
            if (!r.started) return { toast: zh ? '已经在运行' : 'Already running', refresh: true }
            return { toast: zh ? '已启动' : 'Started', refresh: true }
          } catch (err) {
            const msg = String((err && err.message) || '').slice(0, 30)
            return { toast: (zh ? '启动失败：' : 'Failed: ') + msg }
          }
        },
        stop: async (scope, event) => {
          const zh = !String(event.locale).startsWith('en')
          const ok = await stopBot()
          return { toast: ok ? (zh ? '已停止' : 'Stopped') : zh ? '本来就没在跑' : 'Not running', refresh: true }
        },
        deps: async (scope, event) => {
          const zh = !String(event.locale).startsWith('en')
          const d = await checkDeps()
          if (d.ok) return { toast: zh ? '依赖齐全' : 'Dependencies ready' }
          try {
            await installDeps()
            return { toast: zh ? '依赖已装好，点启动' : 'Dependencies installed', refresh: true }
          } catch (err) {
            return { toast: (zh ? '安装失败：' : 'Install failed: ') + String((err && err.message) || '').slice(0, 24) }
          }
        },
        refresh: () => ({ refresh: true }),
      },
    })

    const autostart = setTimeout(() => {
      ensureStarted()
    }, 5000)
    if (ctx.on) ctx.on('dispose', () => clearTimeout(autostart))
  })
}
