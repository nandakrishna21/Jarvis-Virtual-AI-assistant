import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { api, type ChatResponse, type Greeting, type Proposal, type SystemStatus } from '../services/api'
import ApprovalCard from '../components/jarvis/ApprovalCard'
import { useAppSelector } from '../store/hooks'
import { Send, Mic, Bot, User, Minus, Maximize2, Minimize2, ExternalLink, CloudSun, Copy, Check, RotateCcw, Sparkles, Activity } from 'lucide-react'

type Msg = {
  role: 'user' | 'assistant'
  text: string
  proposal?: Proposal
  intent?: string
  openUrl?: string
  openLabel?: string
  weather?: any
  elapsedMs?: number
  at?: number
}

type ActivityItem = {
  id: number
  agent: string
  action?: string
  status: string
  detail?: string
  duration_ms?: number
  created_at?: string
}

type Size = 'sm' | 'md' | 'lg'

const SIZES: { key: Size; label: string; height: string; maxWidth: string }[] = [
  { key: 'sm', label: 'S', height: 'h-[360px]', maxWidth: 'max-w-[720px] mx-auto' },
  { key: 'md', label: 'M', height: 'h-[calc(100dvh-140px)] min-h-[320px]', maxWidth: '' },
  { key: 'lg', label: 'L', height: 'h-[calc(100dvh-120px)] min-h-[360px]', maxWidth: '' },
]

const DEFAULT_GREETING = 'I am JARVIS. Ask me to find jobs, analyze your resume, prepare applications, run automations, check the weather, or open YouTube. I will ask for your approval before taking any action.'

const DEFAULT_QUICK = [
  { label: 'Find Python backend jobs', command: 'Find Python backend jobs in India' },
  { label: 'Analyze my resume', command: 'Analyze my resume' },
  { label: 'Pending approvals', command: 'Show pending approvals' },
  { label: "Today's report", command: "Generate today's report" },
]

const INTENT_LABELS: Record<string, string> = {
  system: 'System scan',
  tasks: 'Task manager',
  gmail: 'Gmail agent',
  news: 'Hiring news',
  study: 'Study coach',
  developer: 'Developer agent',
  files: 'File analyst',
  automation: 'Automation',
  interview: 'Interview tracker',
  approvals: 'Approvals',
  documents: 'Document studio',
  resume_generator: 'Resume generator',
  resume: 'Resume intelligence',
  report: 'Analytics',
  jobs: 'Job discovery',
  chat: 'General chat',
  weather: 'Weather',
  open_site: 'Browser',
  task_action: 'Task action',
  application: 'Application agent',
}

function intentLabel(intent?: string) {
  if (!intent) return ''
  return INTENT_LABELS[intent] || intent.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function shortModel(model?: string) {
  if (!model) return ''
  const tail = model.split('/').pop() || model
  return tail.length > 30 ? `${tail.slice(0, 28)}...` : tail
}

export default function Assistant() {
  const location = useLocation() as any
  const status = useAppSelector((s) => s.app.status) as SystemStatus | null
  const [messages, setMessages] = useState<Msg[]>([{ role: 'assistant', text: DEFAULT_GREETING }])
  const [greeting, setGreeting] = useState<Greeting | null>(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [size, setSize] = useState<Size>('md')
  const [copied, setCopied] = useState<number | null>(null)
  const [showActivity, setShowActivity] = useState(false)
  const [activity, setActivity] = useState<ActivityItem[] | null>(null)
  const [activityBusy, setActivityBusy] = useState(false)
  const recRef = useRef<any>(null)
  const endRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, busy])
  useEffect(() => {
    const prefill = location?.state?.prefill
    if (!prefill) return
    const id = setTimeout(() => { setInput(prefill); window.history.replaceState({}, document.title) }, 0)
    return () => clearTimeout(id)
  }, [location])

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const g = await api.get<Greeting>('/assistant/greeting')
        if (!alive) return
        setGreeting(g)
        setMessages((m) => (
          m.length === 1 && m[0].role === 'assistant' && m[0].text === DEFAULT_GREETING
            ? [{ role: 'assistant', text: g.message || DEFAULT_GREETING, at: Date.now() }]
            : m
        ))
      } catch { /* greeting is optional */ }
    }
    const timer = window.setTimeout(load, 0)
    return () => { alive = false; clearTimeout(timer) }
  }, [])

  const provider = status?.llm?.active || status?.llm?.provider || 'ollama'
  const model = status?.llm?.models?.[provider] || status?.model || ''
  const aiOk = status?.ai_ok ?? !!status?.ollama?.ok
  const isLocal = provider === 'ollama'

  async function send(text?: string) {
    const msg = (text ?? input).trim()
    if (!msg || busy) return
    setInput('')
    const started = performance.now()
    setMessages((m) => [...m, { role: 'user', text: msg, at: Date.now() }])
    setBusy(true)
    try {
      const res = await api.post<ChatResponse>('/assistant/chat', { message: msg })
      const reply = res?.response || res?.error || (res?.ok ? 'Done.' : 'No response.')
      setMessages((m) => [...m, {
        role: 'assistant',
        text: reply,
        proposal: res?.proposal,
        intent: res?.intent,
        openUrl: res?.open_url,
        openLabel: res?.open_label,
        weather: res?.weather,
        elapsedMs: Math.round(performance.now() - started),
        at: Date.now(),
      }])
    } catch (e: any) {
      setMessages((m) => [...m, {
        role: 'assistant',
        text: e?.message || 'Request failed.',
        elapsedMs: Math.round(performance.now() - started),
        at: Date.now(),
      }])
    } finally {
      setBusy(false)
      window.setTimeout(() => inputRef.current?.focus(), 0)
    }
  }

  function newChat() {
    setMessages([{ role: 'assistant', text: greeting?.message || DEFAULT_GREETING, at: Date.now() }])
    setInput('')
    setCopied(null)
    window.setTimeout(() => inputRef.current?.focus(), 0)
  }

  async function toggleActivity() {
    if (showActivity) { setShowActivity(false); return }
    setShowActivity(true)
    if (activity) return
    setActivityBusy(true)
    try {
      const r = await api.get<{ history: ActivityItem[] }>('/assistant/history?limit=8')
      setActivity(r?.history || [])
    } catch {
      setActivity([])
    } finally {
      setActivityBusy(false)
    }
  }

  async function copyMessage(index: number, text: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const el = document.createElement('textarea')
        el.value = text
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        el.remove()
      }
      setCopied(index)
      window.setTimeout(() => setCopied((c) => (c === index ? null : c)), 1500)
    } catch { /* clipboard blocked */ }
  }

  function toggleMic() {
    const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) { alert('Voice input is not supported in this browser.'); return }
    if (listening) { recRef.current?.stop(); setListening(false); return }
    const rec = new SR(); rec.lang = 'en-US'; rec.interimResults = false
    rec.onstart = () => setListening(true)
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    rec.onresult = (ev: any) => { const t = ev?.results?.[0]?.[0]?.transcript; if (t) send(t) }
    recRef.current = rec; rec.start()
  }

  const preset = SIZES.find((s) => s.key === size) || SIZES[1]
  const frameClass = maximized
    ? 'fixed inset-4 z-[80] h-auto'
    : `${preset.height} ${preset.maxWidth}`
  const quickCommands = greeting?.quick_commands?.length ? greeting.quick_commands : DEFAULT_QUICK

  return (
    <div className={`${frameClass} ${minimized ? 'h-auto' : ''} flex flex-col glass-strong rounded-2xl overflow-hidden transition-all duration-200`}>
      <div className="px-3 sm:px-4 py-2 border-b border-[var(--border-soft)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bot size={15} className="text-cyan-300 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-medium text-cyan-100 truncate">AI Assistant</div>
            <div className="flex items-center gap-1.5 text-[10px] text-[var(--muted)] truncate">
              <span className={`inline-block w-1.5 h-1.5 rounded-full ${aiOk ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span>{aiOk ? (isLocal ? 'Local model' : 'Cloud model') : 'AI offline'}</span>
              {model && <><span>·</span><span className="truncate max-w-[170px]" title={model}>{shortModel(model)}</span></>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={toggleActivity} className={`p-1 rounded-md hover:bg-white/10 ${showActivity ? 'text-cyan-200' : 'text-[var(--muted)] hover:text-cyan-200'}`} title="Agent activity" aria-label="Show agent activity"><Activity size={14}/></button>
          <button onClick={newChat} disabled={busy} className="p-1 rounded-md hover:bg-white/10 text-[var(--muted)] hover:text-cyan-200 disabled:opacity-40" title="New chat" aria-label="Start a new chat"><RotateCcw size={14}/></button>
          <div className="flex items-center rounded-md border border-[var(--border-soft)] overflow-hidden">
            {SIZES.map((s) => (
              <button
                key={s.key}
                onClick={() => { setSize(s.key); setMaximized(false); setMinimized(false) }}
                className={`w-6 h-6 text-[11px] font-semibold transition ${size === s.key && !maximized ? 'bg-cyan-500/25 text-cyan-200' : 'text-[var(--muted)] hover:bg-white/10 hover:text-cyan-200'}`}
                title={`${s.key.toUpperCase()} size`}
                aria-label={`Set assistant to ${s.key.toUpperCase()} size`}
              >{s.label}</button>
            ))}
          </div>
          <button onClick={() => setMinimized(v => !v)} className="p-1 rounded-md hover:bg-white/10 text-[var(--muted)] hover:text-cyan-200" title={minimized ? 'Restore' : 'Minimize'} aria-label={minimized ? 'Restore assistant' : 'Minimize assistant'}><Minus size={14}/></button>
          <button onClick={() => { setMaximized(v => !v); setMinimized(false) }} className="p-1 rounded-md hover:bg-white/10 text-[var(--muted)] hover:text-cyan-200" title={maximized ? 'Restore size' : 'Maximize'} aria-label={maximized ? 'Restore assistant size' : 'Maximize assistant'}>{maximized ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}</button>
        </div>
      </div>
      {!minimized && showActivity && (
        <div className="border-b border-[var(--border-soft)] bg-black/15 px-3 py-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[var(--muted)]">
            <span>Recent agent activity</span>
            <button onClick={() => setShowActivity(false)} className="rounded px-1.5 py-0.5 hover:bg-white/10 hover:text-cyan-200">Hide</button>
          </div>
          {activityBusy ? (
            <div className="py-2 text-xs text-[var(--muted)]">Loading activity...</div>
          ) : activity && activity.length > 0 ? (
            <div className="mt-2 max-h-40 space-y-1 overflow-auto">
              {activity.map((item) => (
                <div key={item.id} className="flex items-center gap-2 text-[11px]">
                  <span className={`inline-block h-1.5 w-1.5 rounded-full ${item.status === 'success' ? 'bg-emerald-400' : item.status === 'failed' ? 'bg-red-400' : 'bg-amber-400'}`} />
                  <span className="text-slate-300">{item.agent}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--muted)]">{item.action || item.detail || ''}</span>
                  {typeof item.duration_ms === 'number' && <span className="text-[var(--muted)]">{item.duration_ms} ms</span>}
                </div>
              ))}
            </div>
          ) : (
            <div className="py-2 text-xs text-[var(--muted)]">No agent runs yet.</div>
          )}
        </div>
      )}
      {!minimized && <>
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {messages.map((m, i) => (
          <div key={i} className={`flex gap-3 ${m.role==='user'?'justify-end':'justify-start'}`}>
            {m.role==='assistant' && <div className="w-7 h-7 rounded-full bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 flex-shrink-0"><Bot size={14}/></div>}
            <div className={`max-w-[88%] ${m.role==='user'?'order-1':''}`}>
              <div className={`rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${m.role==='user'?'bg-cyan-500/15 border border-cyan-400/25 text-cyan-50':'bg-white/5 border border-[var(--border-soft)] text-slate-200'}`}>{m.text}</div>
              {m.weather?.current && (
                <div className="mt-2 rounded-xl border border-sky-400/25 bg-sky-500/10 p-3">
                  <div className="flex items-center gap-2 text-xs text-sky-200 mb-1"><CloudSun size={14}/> Weather · {m.weather.location?.name}{m.weather.location?.country ? `, ${m.weather.location.country}` : ''}</div>
                  <div className="text-lg font-semibold text-sky-100">{m.weather.current.temperature}°C · {m.weather.current.condition}</div>
                  <div className="text-[11px] text-[var(--muted)] mt-1">Feels like {m.weather.current.apparent_temperature}°C · Humidity {m.weather.current.humidity}% · Wind {m.weather.current.wind_speed} km/h</div>
                  {Array.isArray(m.weather.forecast) && m.weather.forecast.length > 1 && (
                    <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                      {m.weather.forecast.slice(1).map((d: any, idx: number) => (
                        <div key={idx} className="rounded-lg bg-black/20 border border-[var(--border-soft)] px-2 py-1">
                          <div className="text-[var(--muted)]">{d.date}</div>
                          <div className="text-sky-100">{d.temp_min}° / {d.temp_max}°C</div>
                          <div className="text-[var(--muted)] truncate">{d.condition}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {m.openUrl && (
                <button
                  onClick={() => window.open(m.openUrl, '_blank', 'noopener,noreferrer')}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 hover:bg-cyan-500/25"
                >
                  <ExternalLink size={13}/>{m.openLabel || 'Open link'}
                </button>
              )}
              {m.proposal && <ApprovalCard proposal={m.proposal} onResolved={(p) => setMessages((ms) => ms.map((x, idx) => idx===i ? { ...x, proposal: p } : x))} />}
              {m.role==='assistant' && (m.intent || m.elapsedMs || m.at) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--muted)]">
                  {m.intent && <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/20 bg-cyan-500/10 px-2 py-0.5 text-cyan-200"><Sparkles size={10}/>{intentLabel(m.intent)}</span>}
                  {typeof m.elapsedMs === 'number' && <span>{m.elapsedMs} ms</span>}
                  {m.at && <span>{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
                  <button type="button" onClick={() => copyMessage(i, m.text)} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-white/10 hover:text-cyan-200">
                    {copied === i ? <Check size={10}/> : <Copy size={10}/>} {copied === i ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>
            {m.role==='user' && <div className="w-7 h-7 rounded-full bg-white/10 border border-[var(--border-soft)] flex items-center justify-center text-slate-300 flex-shrink-0"><User size={14}/></div>}
          </div>
        ))}
        {messages.length === 1 && !busy && (
          <div className="pl-10 space-y-2">
            <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--muted)]">Try asking</div>
            <div className="flex flex-wrap gap-2">
              {quickCommands.slice(0, 6).map((q) => (
                <button key={q.command} onClick={() => send(q.command)} className="rounded-full border border-cyan-400/20 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-100 hover:bg-cyan-500/20">
                  {q.label}
                </button>
              ))}
            </div>
            {greeting?.stats && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px] text-[var(--muted)]">
                <span>{greeting.stats.jobs_discovered} jobs indexed</span>
                <span>·</span>
                <span>{greeting.stats.high_match} high matches</span>
                <span>·</span>
                <span>{greeting.pending_approvals} pending approvals</span>
              </div>
            )}
          </div>
        )}
        {busy && (
          <div className="flex gap-3 justify-start">
            <div className="w-7 h-7 rounded-full bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 flex-shrink-0"><Bot size={14}/></div>
            <div className="rounded-xl px-3.5 py-2.5 bg-white/5 border border-[var(--border-soft)]">
              <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <span className="flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 animate-bounce" />
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 animate-bounce" style={{ animationDelay: '-0.15s' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 animate-bounce" style={{ animationDelay: '-0.3s' }} />
                </span>
                JARVIS is routing your request...
              </div>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="p-3 border-t border-[var(--border-soft)] bg-black/10">
        <div className="flex gap-2 items-end">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            placeholder="Message JARVIS..."
            rows={1}
            maxLength={4000}
            className="flex-1 px-3 py-2.5 rounded-lg text-sm resize-none max-h-32 min-h-[44px]"
          />
          <button onClick={toggleMic} className={`px-3 h-[44px] rounded-lg border ${listening ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' : 'bg-white/5 border-[var(--border-soft)] text-[var(--muted)]'}`} title="Voice"><Mic size={16}/></button>
          <button onClick={() => send()} disabled={busy} className="px-4 h-[44px] rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 flex items-center gap-2 text-sm"><Send size={15}/> Send</button>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-[var(--muted)]">
          <span>JARVIS can make mistakes. Review before approving actions.</span>
          {input.length > 0 && <span>{input.length}/4000</span>}
        </div>
      </div>
      </>}
    </div>
  )
}
