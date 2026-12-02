import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Download, Link2, Loader2, Music2, Video, ListVideo, ExternalLink, FolderDown,
  FolderOpen, RefreshCw, Trash2, RotateCcw, HardDrive, FileVideo, FileAudio, AlertTriangle,
} from 'lucide-react'
import { api } from '../services/api'

type YFile = { name: string; size: number; mtime: number; partial: boolean; download_url: string }
type Job = {
  id: string; url: string; kind: string; status: string; title?: string; progress?: number
  speed?: string; eta?: string; filename?: string; error?: string; downloaded?: number
  total?: number; filepath?: string; file_list?: YFile[]; size?: number; dir?: string
}
type DiskGroup = {
  id: string; title: string; status: string; files: YFile[]; completed: number
  total: number; size: number; updated_at: number; dir: string
}
type DiskList = { root: string; jobs: DiskGroup[]; size: number }
type Overview = { jobs: Job[]; disk: DiskList }

function fmtSize(n?: number) {
  if (!n || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n, i = 0
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`
}

function badge(status: string) {
  switch (status) {
    case 'completed': return 'border-emerald-400/30 text-emerald-200 bg-emerald-500/10'
    case 'partial': return 'border-amber-400/30 text-amber-200 bg-amber-500/10'
    case 'failed': return 'border-red-400/30 text-red-200 bg-red-500/10'
    case 'interrupted': return 'border-amber-400/30 text-amber-200 bg-amber-500/10'
    case 'incomplete': return 'border-amber-400/30 text-amber-200 bg-amber-500/10'
    case 'running': return 'border-cyan-400/30 text-cyan-200 bg-cyan-500/10'
    default: return 'border-white/10 text-slate-300 bg-white/5'
  }
}

export default function YouTubeDownloader() {
  const [url, setUrl] = useState('')
  const [mode, setMode] = useState<'video' | 'audio'>('video')
  const [probing, setProbing] = useState(false)
  const [probe, setProbe] = useState<any>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [disk, setDisk] = useState<DiskList | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const runningRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const r = await api.get<Overview>('/youtube/overview')
      setJobs(r?.jobs || [])
      if (r?.disk) setDisk(r.disk)
    } catch {
      const [jr, dr] = await Promise.allSettled([
        api.get<any>('/youtube/jobs'),
        api.get<DiskList>('/youtube/files'),
      ])
      if (jr.status === 'fulfilled') setJobs(jr.value.jobs || [])
      if (dr.status === 'fulfilled') setDisk(dr.value)
    }
  }, [])

  useEffect(() => {
    runningRef.current = jobs.some(j => j.status === 'running' || j.status === 'queued')
  }, [jobs])

  useEffect(() => {
    let timer: number | undefined
    let active = true
    const tick = () => {
      if (!active) return
      if (!document.hidden) refresh()
      timer = window.setTimeout(tick, runningRef.current ? 3000 : 15000)
    }
    timer = window.setTimeout(tick, 0)
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      if (timer) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  async function doProbe() {
    if (!url.trim()) return
    setProbing(true); setError(null); setNotice(null); setProbe(null)
    try {
      const r = await api.get<any>(`/youtube/probe?url=${encodeURIComponent(url.trim())}`)
      if (r.error || r.ok === false) setError(r.error || 'Probe failed')
      else setProbe(r)
    } catch (e: any) { setError(e?.message || 'Probe failed') }
    finally { setProbing(false) }
  }

  async function startDownload(target = url, kind: 'video' | 'audio' = mode) {
    if (!target.trim()) return
    setBusy(true); setError(null); setNotice(null)
    try {
      const r = await api.post<any>('/youtube/download', { url: target.trim(), mode: kind })
      if (r.error || r.ok === false) setError(r.error || 'Download failed')
      else {
        setProbe(null)
        runningRef.current = true
        setNotice(r.already_running ? 'That download is already running.' : 'Download started. Keep JARVIS running while it works.')
        await refresh()
      }
    } catch (e: any) { setError(e?.message || 'Download failed') }
    finally { setBusy(false) }
  }

  async function retry(job: Job) {
    if (!job.url) return
    await startDownload(job.url, job.kind === 'audio' ? 'audio' : 'video')
  }

  async function remove(jobId: string, label: string) {
    if (confirmId !== jobId) { setConfirmId(jobId); return }
    setConfirmId(null)
    try {
      const r = await api.del<any>(`/youtube/jobs/${encodeURIComponent(jobId)}`)
      if (r.error || r.ok === false) setError(r.error || 'Delete failed')
      else setNotice(`Deleted ${label}.`)
      await refresh()
    } catch (e: any) { setError(e?.message || 'Delete failed') }
  }

  async function openFolder() {
    setError(null); setNotice(null)
    try {
      const r = await api.post<any>('/youtube/open-folder')
      if (r.ok === false) setError(r.error || 'Could not open folder')
      else setNotice(`Opened ${r.path} on the JARVIS computer.`)
    } catch (e: any) { setError(e?.message || 'Could not open folder') }
  }

  const diskGroups = disk?.jobs || []

  return (
    <div className="space-y-4 pb-4">
      <div className="rounded-3xl border border-white/10 bg-[linear-gradient(180deg,rgba(15,23,42,0.7),rgba(2,6,23,0.55))] p-5">
        <div className="inline-flex items-center gap-2 rounded-full border border-red-400/20 bg-red-500/10 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-red-100"><ListVideo size={12}/> YouTube Downloader</div>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-white">Download videos, playlists and audio</h1>
        <p className="mt-1 text-sm text-slate-400">Paste a video or playlist URL. Files are saved on the JARVIS computer under <code className="text-cyan-200">data/downloads/youtube</code> and can be downloaded from the file manager below.</p>

        <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_auto_auto_auto]">
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
            <Link2 size={16} className="text-slate-400 shrink-0"/>
            <input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=... or playlist?list=..." className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"/>
          </div>
          <select value={mode} onChange={e => setMode(e.target.value as any)} className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-slate-100">
            <option value="video">Video (MP4)</option>
            <option value="audio">Audio (MP3)</option>
          </select>
          <button onClick={doProbe} disabled={probing || !url.trim()} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-100 hover:bg-white/10 disabled:opacity-40 inline-flex items-center justify-center gap-2">{probing ? <Loader2 size={16} className="animate-spin"/> : <ListVideo size={16}/>}Inspect</button>
          <button onClick={() => startDownload()} disabled={busy || !url.trim()} className="rounded-2xl border border-cyan-400/30 bg-cyan-500/15 px-4 py-3 text-sm text-cyan-50 hover:bg-cyan-500/25 disabled:opacity-40 inline-flex items-center justify-center gap-2">{busy ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}Download</button>
        </div>
        {error && <div className="mt-3 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}
        {notice && <div className="mt-3 rounded-xl border border-cyan-400/20 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-100">{notice}</div>}

        {probe && (
          <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-100">{probe.title}</div>
                <div className="text-xs text-slate-400">{probe.is_playlist ? `Playlist · ${probe.count} items` : 'Single video'}{probe.uploader ? ` · ${probe.uploader}` : ''}</div>
              </div>
              {probe.webpage_url && <a href={probe.webpage_url} target="_blank" rel="noreferrer" className="text-cyan-200 text-xs inline-flex items-center gap-1"><ExternalLink size={13}/>Open</a>}
            </div>
            {probe.is_playlist && Array.isArray(probe.items) && probe.items.length > 0 && (
              <div className="mt-3 max-h-56 overflow-auto space-y-1.5 pr-1">
                {probe.items.slice(0, 50).map((it: any, i: number) => (
                  <div key={it.id || i} className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-300 flex items-center gap-2"><span className="text-slate-500 w-6">{i + 1}</span><span className="truncate">{it.title || it.id || 'Item'}</span></div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-3xl border border-white/10 bg-black/20 p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm font-medium text-slate-100 flex items-center gap-2"><FolderDown size={15} className="text-cyan-300"/>Downloads</div>
          <button onClick={refresh} className="text-xs text-slate-400 hover:text-cyan-200 inline-flex items-center gap-1"><RefreshCw size={12}/>Refresh</button>
        </div>
        <div className="space-y-3">
          {jobs.length === 0 && <div className="text-sm text-slate-500 rounded-xl border border-dashed border-white/10 p-4">No downloads yet.</div>}
          {jobs.map(j => {
            const files = (j.file_list || []).filter(f => !f.partial)
            const shown = files.slice(0, 4)
            const more = files.length - shown.length
            return (
              <div key={j.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm text-slate-100 truncate flex items-center gap-2">
                      {j.kind === 'audio' ? <Music2 size={14} className="text-emerald-300"/> : <Video size={14} className="text-cyan-300"/>}
                      {j.filename || j.title || j.url}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{j.url || j.dir}</div>
                  </div>
                  <div className={`text-[11px] px-2 py-1 rounded-full border shrink-0 ${badge(j.status)}`}>{j.status}</div>
                </div>
                <div className="mt-3 h-2 rounded-full bg-white/10 overflow-hidden"><div className={`h-full ${j.status === 'failed' ? 'bg-red-400/70' : j.status === 'partial' || j.status === 'interrupted' ? 'bg-amber-400/80' : 'bg-cyan-400/80'}`} style={{width: `${Math.max(0, Math.min(100, j.progress || 0))}%`}}/></div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span>{Math.round(j.progress || 0)}%</span>
                  {j.speed && <span>{j.speed}</span>}
                  {j.eta && <span>ETA {j.eta}</span>}
                  {(j.total || 0) > 0 && <span>{j.downloaded || 0}/{j.total} items</span>}
                  {(j.size || 0) > 0 && <span>{fmtSize(j.size)}</span>}
                </div>
                {shown.length > 0 && (
                  <div className="mt-3 space-y-1">
                    {shown.map(f => (
                      <a key={f.name} href={f.download_url} className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400/30 hover:text-cyan-100">
                        {j.kind === 'audio' ? <FileAudio size={13} className="text-emerald-300 shrink-0"/> : <FileVideo size={13} className="text-cyan-300 shrink-0"/>}
                        <span className="truncate flex-1">{f.name}</span>
                        <span className="text-slate-500 shrink-0">{fmtSize(f.size)}</span>
                        <Download size={12} className="shrink-0"/>
                      </a>
                    ))}
                    {more > 0 && <div className="text-[11px] text-slate-500 pl-1">+{more} more file{more === 1 ? '' : 's'} in the file manager below</div>}
                  </div>
                )}
                {j.error && <div className="mt-2 text-xs text-amber-200/90">{j.error}</div>}
                {j.url && j.status !== 'running' && j.status !== 'queued' && (
                  <button onClick={() => retry(j)} disabled={busy} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-[11px] text-cyan-100 hover:bg-cyan-500/20 disabled:opacity-40"><RotateCcw size={12}/>{j.status === 'completed' ? 'Re-check' : 'Retry / resume'}</button>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="rounded-3xl border border-white/10 bg-black/20 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="text-sm font-medium text-slate-100 flex items-center gap-2"><HardDrive size={15} className="text-cyan-300"/>Files on disk</div>
          <div className="flex items-center gap-2">
            <button onClick={openFolder} className="text-xs rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-slate-200 hover:bg-white/10 inline-flex items-center gap-1.5"><FolderOpen size={13}/>Open folder</button>
            <button onClick={refresh} className="text-xs rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-slate-200 hover:bg-white/10 inline-flex items-center gap-1.5"><RefreshCw size={13}/>Refresh</button>
          </div>
        </div>
        {disk?.root && (
          <div className="mb-3 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-slate-300">Folder</span>
              <code className="text-cyan-200 break-all">{disk.root}</code>
              <span className="text-slate-500">·</span>
              <span>{fmtSize(disk.size)} total</span>
              <span className="text-slate-500">·</span>
              <span>{diskGroups.length} job folder{diskGroups.length === 1 ? '' : 's'}</span>
            </div>
          </div>
        )}
        <div className="space-y-3">
          {diskGroups.length === 0 && <div className="text-sm text-slate-500 rounded-xl border border-dashed border-white/10 p-4">No files on disk yet. Start a download above.</div>}
          {diskGroups.map(g => {
            const job = jobs.find(j => j.id === g.id)
            const completed = g.files.filter(f => !f.partial)
            const partials = g.files.filter(f => f.partial)
            return (
              <div key={g.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm text-slate-100 truncate">{g.title}</div>
                    <div className="text-[11px] text-slate-400 truncate">{g.dir}</div>
                  </div>
                  <div className={`text-[11px] px-2 py-1 rounded-full border shrink-0 ${badge(g.status)}`}>{g.status}</div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span>{g.completed}/{g.total} complete</span>
                  <span>{fmtSize(g.size)}</span>
                  {partials.length > 0 && <span className="text-amber-200 inline-flex items-center gap-1"><AlertTriangle size={11}/>{partials.length} incomplete</span>}
                </div>
                <div className="mt-3 space-y-1">
                  {completed.map(f => (
                    <a key={f.name} href={f.download_url} className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400/30 hover:text-cyan-100">
                      <FileVideo size={13} className="text-cyan-300 shrink-0"/>
                      <span className="truncate flex-1">{f.name}</span>
                      <span className="text-slate-500 shrink-0">{fmtSize(f.size)}</span>
                      <Download size={12} className="shrink-0"/>
                    </a>
                  ))}
                  {partials.map(f => (
                    <div key={f.name} className="flex items-center gap-2 rounded-lg border border-amber-400/15 bg-amber-500/[0.06] px-3 py-1.5 text-[11px] text-amber-100/90">
                      <AlertTriangle size={12} className="shrink-0"/>
                      <span className="truncate flex-1">{f.name}</span>
                      <span className="text-amber-200/70 shrink-0">{fmtSize(f.size)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {job?.url && job.status !== 'running' && job.status !== 'queued' && (
                    <button onClick={() => retry(job)} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-[11px] text-cyan-100 hover:bg-cyan-500/20 disabled:opacity-40"><RotateCcw size={12}/>Retry / resume</button>
                  )}
                  <button onClick={() => remove(g.id, g.title)} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] ${confirmId === g.id ? 'border-red-400/40 bg-red-500/20 text-red-100' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}>
                    <Trash2 size={12}/>{confirmId === g.id ? 'Confirm delete' : 'Delete'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-[11px] text-slate-500">Downloads run on the JARVIS computer. Restarting the app pauses them; use Retry to resume from the partial files. Partial (<code>.part</code>) files cannot be downloaded until complete.</p>
      </div>
    </div>
  )
}
