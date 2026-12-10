import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Sparkles, CornerDownLeft, ArrowRight } from 'lucide-react'

type Item = { to: string; label: string; short?: string }

type Props = {
  open: boolean
  onClose: () => void
  items: Item[]
}

type Entry = {
  id: string
  label: string
  hint: string
  run: () => void
}

const QUICK_ASKS = [
  { label: 'Find Python backend jobs', command: 'Find Python backend jobs in India' },
  { label: 'Analyze my resume', command: 'Analyze my resume' },
  { label: 'Show pending approvals', command: 'Show pending approvals' },
  { label: "Generate today's report", command: "Generate today's report" },
]

export default function CommandPalette({ open, onClose, items }: Props) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  const entries = useMemo<Entry[]>(() => {
    const q = query.trim().toLowerCase()
    const pages: Entry[] = items
      .filter((item) => !q || item.label.toLowerCase().includes(q) || item.to.toLowerCase().includes(q))
      .map((item) => ({
        id: `page-${item.to}`,
        label: item.label,
        hint: 'Page',
        run: () => navigate(item.to),
      }))

    const asks: Entry[] = q
      ? [{
          id: 'ask',
          label: `Ask JARVIS: ${query.trim()}`,
          hint: 'Assistant',
          run: () => navigate('/assistant', { state: { prefill: query.trim() } }),
        }]
      : QUICK_ASKS.map((item) => ({
          id: `ask-${item.command}`,
          label: item.label,
          hint: 'Ask JARVIS',
          run: () => navigate('/assistant', { state: { prefill: item.command } }),
        }))

    return [...asks, ...pages]
  }, [items, navigate, query])

  if (!open) return null

  const run = (entry?: Entry) => {
    if (!entry) return
    onClose()
    entry.run()
  }

  const clamped = Math.min(active, Math.max(entries.length - 1, 0))

  return (
    <div className="fixed inset-0 z-[100] bg-black/70 p-3 sm:p-6" onClick={onClose}>
      <div className="mx-auto max-w-xl overflow-hidden glass-strong rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-[var(--border-soft)] p-3">
          <Search size={16} className="shrink-0 text-cyan-300" />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose() }
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((v) => Math.min(v + 1, entries.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((v) => Math.max(v - 1, 0)) }
              if (e.key === 'Enter') { e.preventDefault(); run(entries[clamped]) }
            }}
            placeholder="Search pages or ask JARVIS..."
            className="flex-1 bg-transparent px-1 py-1.5 text-sm outline-none"
          />
          <kbd className="rounded border border-[var(--border-soft)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">Esc</kbd>
        </div>
        <div className="max-h-[60vh] overflow-auto p-2">
          {entries.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-[var(--muted)]">No matching pages or commands.</div>
          ) : entries.map((entry, index) => (
            <button
              key={entry.id}
              onClick={() => run(entry)}
              onMouseEnter={() => setActive(index)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${index === clamped ? 'bg-cyan-500/15 text-cyan-100' : 'text-slate-300 hover:bg-white/5'}`}
            >
              {entry.hint === 'Ask JARVIS' || entry.hint === 'Assistant' ? <Sparkles size={14} className="shrink-0 text-cyan-300" /> : <ArrowRight size={14} className="shrink-0 text-slate-500" />}
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              <span className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{entry.hint}</span>
              {index === clamped && <CornerDownLeft size={12} className="text-cyan-300" />}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-[var(--border-soft)] px-3 py-2 text-[10px] text-[var(--muted)]">
          <span>Ctrl K · ↑↓ navigate · Enter select</span>
          <span>{entries.length} result{entries.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  )
}
