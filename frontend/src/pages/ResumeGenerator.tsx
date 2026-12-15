import { useEffect, useState } from 'react'
import { api, uploadFile } from '../services/api'
import DocumentDownloads from '../components/DocumentDownloads'
import { emptyDetails } from '../store/slices/resumeSlice'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { FileText, Check, Plus, X, Save, User, Upload, Target, Copy, Wand2, Briefcase } from 'lucide-react'

type Group = 'experience' | 'education' | 'projects'

export default function ResumeGenerator() {
  const dispatch = useAppDispatch()
  const details = useAppSelector((s) => s.resume.details)
  const resumeId = useAppSelector((s) => s.resume.resumeId)
  const resumeDirty = useAppSelector((s) => s.resume.dirty)

  const [jd, setJd] = useState('')
  const [role, setRole] = useState('')
  const [company, setCompany] = useState('')
  const [result, setResult] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [tab, setTab] = useState<'ats' | 'builder'>('ats')
  const [mode, setMode] = useState<'upload' | 'build'>('upload')
  const [file, setFile] = useState<File | null>(null)
  const [jdFile, setJdFile] = useState<File | null>(null)
  const [activeResume, setActiveResume] = useState<any>(null)
  const [skillInput, setSkillInput] = useState('')
  const [linkInput, setLinkInput] = useState('')
  const [copied, setCopied] = useState(false)

  async function loadActiveResume() {
    try {
      const list = await api.get<any>('/resumes')
      const activeId = list?.active_id ?? list?.resumes?.[0]?.id ?? null
      const current = (list?.resumes || []).find((r: any) => r.id === activeId) || list?.resumes?.[0] || null
      setActiveResume(current)
      return current
    } catch { return null }
  }

  async function loadDetails() {
    try {
      const list = await api.get<any>('/resumes')
      const activeId = list?.active_id ?? list?.resumes?.[0]?.id ?? null
      const current = (list?.resumes || []).find((r: any) => r.id === activeId) || null
      setActiveResume(current)
      if (!activeId) return
      const r = await api.get<any>(`/resumes/${activeId}/details`)
      if (r?.details) dispatch({ type: 'resume/load', payload: { resumeId: activeId, details: r.details } })
    } catch {}
  }

  useEffect(() => {
    let on = true
    ;(async () => {
      try {
        const list = await api.get<any>('/resumes')
        if (!on) return
        const activeId = list?.active_id ?? list?.resumes?.[0]?.id ?? null
        setActiveResume((list?.resumes || []).find((r: any) => r.id === activeId) || list?.resumes?.[0] || null)
        if (activeId) {
          const r = await api.get<any>(`/resumes/${activeId}/details`)
          if (on && r?.details) dispatch({ type: 'resume/load', payload: { resumeId: activeId, details: r.details } })
        }
      } catch {}
    })()
    return () => { on = false }
  }, [dispatch])

  async function runAts(save = false) {
    if (!jd.trim()) { setMsg('Paste the job description first.'); return }
    setBusy(true); setMsg(null)
    try {
      const path = save ? '/resume-generator/save' : '/resume-generator/preview'
      const r = await api.post<any>(path, { jd, role: role || null, company: company || null, polish_summary: true })
      if (r?.error) setMsg(r.error)
      else {
        setResult(r)
        const pct = r?.analysis?.coverage_pct ?? 0
        const missing = r?.analysis?.gaps?.length ?? 0
        setMsg(save ? `Tailored resume saved (${pct}% ATS match). Download DOCX/PDF below.` : `ATS score ${pct}%. ${missing} missing keyword${missing === 1 ? '' : 's'}.`)
      }
    } catch (e: any) { setMsg(e?.message || 'ATS check failed') }
    finally { setBusy(false) }
  }

  async function uploadResume() {
    if (!file) return
    setBusy(true); setMsg(null)
    try {
      const r = await uploadFile<any>('/resumes/upload', file)
      if (r?.error) { setMsg(r.error); return }
      setFile(null)
      await loadActiveResume()
      if (jd.trim()) {
        setMsg('Resume uploaded. Checking ATS score...')
        const preview = await api.post<any>('/resume-generator/preview', { jd, role: role || null, company: company || null, polish_summary: true })
        if (preview?.error) setMsg(`Resume uploaded. ${preview.error}`)
        else {
          setResult(preview)
          const pct = preview?.analysis?.coverage_pct ?? 0
          const missing = preview?.analysis?.gaps?.length ?? 0
          setMsg(`Resume uploaded. ATS score ${pct}% with ${missing} missing keyword${missing === 1 ? '' : 's'}.`)
        }
      } else {
        setMsg(`Resume uploaded (${r?.skills?.length || 0} skills detected). Paste a JD and click Check ATS score.`)
      }
    } catch (e: any) { setMsg(e?.message || 'Upload failed') }
    finally { setBusy(false) }
  }

  async function saveDetails() {
    setBusy(true); setMsg(null)
    dispatch({ type: 'resume/saving', payload: true })
    try {
      let rid = resumeId
      if (!rid) {
        const created = await api.post<any>('/resumes/scratch')
        if (created?.error) throw new Error(created.error)
        rid = created.resume.id
        dispatch({ type: 'resume/load', payload: { resumeId: rid, details } })
      }
      const r = await api.put<any>(`/resumes/${rid}/details`, details)
      if (r?.error) { dispatch({ type: 'resume/error', payload: r.error }); setMsg(r.error) }
      else {
        dispatch({ type: 'resume/saved' })
        setMsg(`Details saved (${r?.skills?.length || 0} skills). Now check ATS or generate the tailored resume.`)
        await loadDetails()
      }
    } catch (e: any) {
      dispatch({ type: 'resume/error', payload: e?.message || 'Could not save details' })
      setMsg(e?.message || 'Could not save details')
    } finally { setBusy(false) }
  }

  async function startScratch() {
    const hasContent = !!resumeId || !!details.name || !!details.summary || details.skills.length > 0 || details.experience.length > 0 || details.education.length > 0 || details.projects.length > 0
    if (hasContent && !window.confirm('Start a blank resume? This clears the form on this device.')) return
    setBusy(true); setMsg(null)
    try {
      const r = await api.post<any>('/resumes/scratch')
      if (r?.error) { setMsg(r.error); return }
      dispatch({ type: 'resume/load', payload: { resumeId: r.resume.id, details: emptyDetails() } })
      setMsg('Blank resume created. Fill details, save, then generate/check ATS.')
    } catch (e: any) { setMsg(e?.message || 'Could not create a blank resume') }
    finally { setBusy(false) }
  }

  function addMissingSkill(skill: string) {
    const value = skill.trim()
    if (!value) return
    if (details.skills.some((s) => s.toLowerCase() === value.toLowerCase())) { setMsg(`"${value}" is already in your skills.`); return }
    dispatch({ type: 'resume/setField', payload: { field: 'skills', value: [...details.skills, value] } })
    setMsg(`Added "${value}" to skills. Save details, then re-check ATS.`)
  }

  async function copyMissing() {
    const gaps = result?.analysis?.gaps || []
    if (!gaps.length) return
    try { await navigator.clipboard.writeText(gaps.join(', ')); setMsg('Missing keywords copied.') } catch { setMsg('Could not copy.') }
  }

  async function uploadJd() {
    if (!jdFile) return
    setBusy(true); setMsg(null)
    try {
      const r = await uploadFile<any>('/resume-generator/jd-upload', jdFile)
      if (r?.error) { setMsg(r.error); return }
      setJd(r.jd || '')
      if (r.title && !role) setRole(r.title)
      if (r.company && !company) setCompany(r.company)
      setJdFile(null)
      setMsg(`JD loaded${r.filename ? ` from ${r.filename}` : ''}. ${r.skills?.length || 0} keywords detected.`)
    } catch (e: any) {
      setMsg(e?.message || 'Could not read JD file')
    } finally { setBusy(false) }
  }

  async function copyText() {
    const text = result?.content || ''
    if (!text) return
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { setMsg('Could not copy.') }
  }

  const setField = (field: string, value: any) => dispatch({ type: 'resume/setField', payload: { field, value } })
  const updateEntry = (group: Group, index: number, field: string, value: string) => dispatch({ type: 'resume/setEntry', payload: { section: group, index, value: { [field]: value } } })
  const addEntry = (group: Group) => dispatch({ type: 'resume/addEntry', payload: { section: group } })
  const removeEntry = (group: Group, index: number) => dispatch({ type: 'resume/removeEntry', payload: { section: group, index } })

  function addSkill() {
    const value = skillInput.trim().toLowerCase()
    if (!value || details.skills.includes(value)) { setSkillInput(''); return }
    setField('skills', [...details.skills, value]); setSkillInput('')
  }
  function addLink() {
    const value = linkInput.trim()
    if (!value || details.links.includes(value)) { setLinkInput(''); return }
    setField('links', [...details.links, value]); setLinkInput('')
  }

  const analysis = result?.analysis
  const content = result?.content || result?.document?.content || ''
  const score = analysis ? Math.round(analysis.coverage_pct) : null
  const scoreTone = score === null ? 'text-[var(--muted)]' : score >= 75 ? 'text-emerald-300' : score >= 50 ? 'text-amber-300' : 'text-red-300'
  const scoreBar = score === null ? 'bg-slate-500/30' : score >= 75 ? 'bg-emerald-400' : score >= 50 ? 'bg-amber-400' : 'bg-red-400'

  const entryForm = (group: Group, label: string) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs text-[var(--muted)] uppercase tracking-wide">{label}</div>
        <button onClick={() => addEntry(group)} className="px-2 py-1 rounded border border-cyan-400/30 text-cyan-200 inline-flex items-center gap-1 text-xs"><Plus size={11} /> Add</button>
      </div>
      {details[group].length === 0 && <div className="text-xs text-[var(--muted)] rounded-lg border border-dashed border-[var(--border-soft)] p-3">No {label.toLowerCase()} added yet.</div>}
      {details[group].map((entry, idx) => (
        <div key={idx} className="p-3 rounded-lg border border-[var(--border-soft)] bg-black/20 space-y-2">
          <div className="flex items-center gap-2">
            <input value={entry.title} onChange={e => updateEntry(group, idx, 'title', e.target.value)}
              placeholder={group === 'education' ? 'Degree / Certification' : group === 'projects' ? 'Project name' : 'Job title'}
              className="flex-1 px-2 py-1.5 rounded text-xs bg-black/30 border border-[var(--border-soft)]" />
            <button onClick={() => removeEntry(group, idx)} className="text-red-300 hover:text-red-200 p-1"><X size={13} /></button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input value={entry.organization} onChange={e => updateEntry(group, idx, 'organization', e.target.value)}
              placeholder={group === 'projects' ? 'Tech / link' : 'Company / Institution'} className="px-2 py-1.5 rounded text-xs bg-black/30 border border-[var(--border-soft)]" />
            <input value={entry.location} onChange={e => updateEntry(group, idx, 'location', e.target.value)} placeholder="Location (optional)" className="px-2 py-1.5 rounded text-xs bg-black/30 border border-[var(--border-soft)]" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input value={entry.start_date} onChange={e => updateEntry(group, idx, 'start_date', e.target.value)} placeholder="Start (e.g. 2024)" className="px-2 py-1.5 rounded text-xs bg-black/30 border border-[var(--border-soft)]" />
            <input value={entry.end_date} onChange={e => updateEntry(group, idx, 'end_date', e.target.value)} placeholder="End / Present" className="px-2 py-1.5 rounded text-xs bg-black/30 border border-[var(--border-soft)]" />
          </div>
          <textarea value={entry.description} onChange={e => updateEntry(group, idx, 'description', e.target.value)} rows={3}
            placeholder="One real achievement per line. Use numbers where possible."
            className="w-full px-2 py-1.5 rounded text-xs bg-black/30 border border-[var(--border-soft)] font-mono" />
        </div>
      ))}
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="glass-strong rounded-2xl p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-cyan-100"><Briefcase size={18} /><h1 className="text-xl font-semibold">Resume Studio</h1></div>
            <p className="text-sm text-[var(--muted)] mt-1 max-w-3xl">JD-first workflow: paste a job description, use your resume or build one with AI, get ATS score + missing keywords, then export DOCX/PDF.</p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs min-w-[280px]">
            <div className={`rounded-xl border p-3 ${jd.trim() ? 'border-emerald-400/30 bg-emerald-500/5' : 'border-[var(--border-soft)] bg-black/10'}`}><div className="text-[var(--muted)]">Step 1</div><div className={jd.trim() ? 'text-emerald-200 mt-1' : 'text-slate-200 mt-1'}>JD {jd.trim() ? 'ready' : 'needed'}</div></div>
            <div className={`rounded-xl border p-3 ${activeResume ? 'border-emerald-400/30 bg-emerald-500/5' : 'border-[var(--border-soft)] bg-black/10'}`}><div className="text-[var(--muted)]">Step 2</div><div className={activeResume ? 'text-emerald-200 mt-1' : 'text-slate-200 mt-1'}>Resume {activeResume ? 'ready' : 'needed'}</div></div>
            <div className={`rounded-xl border p-3 ${analysis ? 'border-cyan-400/30 bg-cyan-500/5' : 'border-[var(--border-soft)] bg-black/10'}`}><div className="text-[var(--muted)]">Step 3</div><div className={analysis ? 'text-cyan-100 mt-1 font-semibold' : 'text-slate-200 mt-1'}>{analysis ? `${score}% ATS` : 'Check'}</div></div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <button onClick={() => setTab('ats')} className={`px-3 py-1.5 rounded-lg border ${tab === 'ats' ? 'border-cyan-400/40 text-cyan-200 bg-cyan-500/10' : 'border-[var(--border-soft)] text-[var(--muted)]'}`}>ATS Check</button>
          <button onClick={() => { setTab('builder'); loadDetails() }} className={`px-3 py-1.5 rounded-lg border ${tab === 'builder' ? 'border-cyan-400/40 text-cyan-200 bg-cyan-500/10' : 'border-[var(--border-soft)] text-[var(--muted)]'}`}>Resume Builder</button>
        </div>
        {msg && <div className="mt-3 text-sm text-slate-200">{msg}</div>}
      </div>

      {tab === 'ats' && (
        <div className="grid grid-cols-1 xl:grid-cols-[1.05fr_.95fr] gap-4">
          <div className="space-y-4">
            <div className="glass rounded-2xl p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="text-sm text-cyan-200 font-medium">1. Job description</div>
                <div className="text-[11px] text-[var(--muted)]">{jd.trim().length} chars</div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 sm:items-center mb-3">
                <input type="file" accept=".pdf,.docx,.txt" onChange={e => setJdFile(e.target.files?.[0] || null)} className="text-xs text-slate-300 flex-1" />
                <button onClick={uploadJd} disabled={!jdFile || busy} className="px-3 py-2 rounded-lg border border-[var(--border-soft)] text-[var(--muted)] hover:text-cyan-200 disabled:opacity-50 inline-flex items-center gap-2 justify-center"><Upload size={14} />Load JD file</button>
              </div>
              <textarea value={jd} onChange={e => setJd(e.target.value)} rows={11}
                placeholder={'Paste the full job description here.\n\nInclude responsibilities and required skills for the best keyword match.'}
                className="w-full text-xs text-slate-200 bg-black/20 rounded p-3 border border-[var(--border-soft)] font-mono" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                <input value={role} onChange={e => setRole(e.target.value)} placeholder="Target role (optional)" className="px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
                <input value={company} onChange={e => setCompany(e.target.value)} placeholder="Company (optional)" className="px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
              </div>
            </div>

            <div className="glass rounded-2xl p-4">
              <div className="text-sm text-cyan-200 font-medium mb-3">2. Resume source</div>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <button onClick={() => setMode('upload')} className={`rounded-xl border p-3 text-left transition ${mode === 'upload' ? 'border-cyan-400/40 bg-cyan-500/10' : 'border-[var(--border-soft)] bg-black/10 hover:bg-white/5'}`}>
                  <div className="flex items-center gap-2 text-sm text-slate-100"><Upload size={15} /> Upload & tailor resume</div>
                  <div className="text-[11px] text-[var(--muted)] mt-1">Upload existing PDF/DOCX/TXT and match to JD.</div>
                </button>
                <button onClick={() => { setMode('build'); loadDetails() }} className={`rounded-xl border p-3 text-left transition ${mode === 'build' ? 'border-cyan-400/40 bg-cyan-500/10' : 'border-[var(--border-soft)] bg-black/10 hover:bg-white/5'}`}>
                  <div className="flex items-center gap-2 text-sm text-slate-100"><Wand2 size={15} /> AI Resume Builder</div>
                  <div className="text-[11px] text-[var(--muted)] mt-1">Create/edit details and generate a JD-based resume.</div>
                </button>
              </div>
              <div className="rounded-lg border border-[var(--border-soft)] bg-black/20 p-3 mb-3">
                <div className="text-xs text-[var(--muted)]">Active resume</div>
                <div className="text-sm text-slate-200 mt-1 break-all">{activeResume?.file_path || 'No resume loaded yet'}</div>
                <div className="text-xs text-[var(--muted)] mt-1">{activeResume ? `${activeResume.text_length || 0} chars ? ${(activeResume.extracted_skills || '').split(',').filter(Boolean).length} detected skills` : 'Upload a file or save your details in Resume Builder.'}</div>
              </div>
              {mode === 'upload' ? (
                <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                  <input type="file" accept=".pdf,.docx,.txt" onChange={e => setFile(e.target.files?.[0] || null)} className="text-xs text-slate-300 flex-1" />
                  <button onClick={uploadResume} disabled={!file || busy} className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 inline-flex items-center gap-2 justify-center"><Upload size={14} />{busy ? 'Working...' : 'Upload & check'}</button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => { setTab('builder'); loadDetails() }} className="px-3 py-2 rounded-lg border border-[var(--border-soft)] text-[var(--muted)] hover:text-cyan-200 inline-flex items-center gap-2"><User size={14} />Open Resume Builder</button>
                  <button onClick={saveDetails} disabled={busy} className="px-3 py-2 rounded-lg border border-cyan-400/30 text-cyan-100 bg-cyan-500/10 disabled:opacity-50 inline-flex items-center gap-2"><Save size={14} />Save details</button>
                  <button onClick={() => runAts(false)} disabled={busy || !jd.trim()} className="px-3 py-2 rounded-lg border border-violet-400/30 text-violet-200 hover:bg-violet-500/10 disabled:opacity-50 inline-flex items-center gap-2"><Wand2 size={14} />Generate AI resume</button>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={() => runAts(false)} disabled={busy || !jd.trim()} className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 inline-flex items-center gap-2"><Target size={14} />{busy ? 'Checking...' : 'Check ATS score'}</button>
                <button onClick={() => runAts(true)} disabled={busy || !jd.trim()} className="px-4 py-2 rounded-lg border border-emerald-400/30 text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-50 inline-flex items-center gap-2"><FileText size={14} />Generate & save DOCX/PDF</button>
              </div>
              <div className="mt-2 text-[11px] text-[var(--muted)]">Voice: say "generate resume from this job description ..." then approve. Download appears here as DOCX/PDF/TXT.</div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="glass rounded-2xl p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm text-cyan-200 font-medium">ATS match score</div>
                  <div className="text-xs text-[var(--muted)] mt-1">Keyword match between this JD and your active resume.</div>
                </div>
                <div className={`text-5xl font-semibold tracking-tight ${scoreTone}`}>{score ?? '--'}<span className="text-lg text-[var(--muted)]">%</span></div>
              </div>
              <div className="mt-4 h-2.5 rounded-full bg-white/10 overflow-hidden"><div className={`h-full rounded-full transition-all ${scoreBar}`} style={{ width: `${score ?? 0}%` }} /></div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg border border-[var(--border-soft)] bg-black/20 p-3"><div className="text-[var(--muted)]">JD keywords</div><div className="mt-1 text-lg text-slate-100">{analysis?.jd_skills?.length ?? 0}</div></div>
                <div className="rounded-lg border border-emerald-400/20 bg-emerald-500/5 p-3"><div className="text-emerald-300/90">Matched</div><div className="mt-1 text-lg text-emerald-200">{analysis?.covered?.length ?? 0}</div></div>
                <div className="rounded-lg border border-amber-400/20 bg-amber-500/5 p-3"><div className="text-amber-300/90">Missing</div><div className="mt-1 text-lg text-amber-200">{analysis?.gaps?.length ?? 0}</div></div>
              </div>
              {!analysis && <div className="mt-4 text-sm text-[var(--muted)] rounded-lg border border-dashed border-[var(--border-soft)] p-3">Paste a JD and upload/build your resume, then click <span className="text-cyan-200">Check ATS score</span>.</div>}
            </div>

            {analysis && (
              <div className="glass rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="text-sm text-cyan-200 font-medium">Missing keywords</div>
                  <div className="flex items-center gap-2">
                    <button onClick={copyMissing} className="text-[11px] text-[var(--muted)] hover:text-cyan-200">Copy missing</button>
                    <span className="text-[11px] text-[var(--muted)]">Click to add if true</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 min-h-[2rem]">
                  {analysis.gaps.map((s: string) => (
                    <button key={s} onClick={() => addMissingSkill(s)} title="Add to skills (only if true)" className="px-2 py-1 rounded-full border border-amber-400/30 text-amber-200 hover:bg-amber-500/10 inline-flex items-center gap-1 text-xs"><Plus size={10} />{s}</button>
                  ))}
                  {analysis.gaps.length === 0 && <span className="text-sm text-emerald-200">No missing keywords detected.</span>}
                </div>
                <div className="mt-4 pt-3 border-t border-[var(--border-soft)]">
                  <div className="text-xs text-emerald-300 mb-1.5 inline-flex items-center gap-1"><Check size={11} /> Matched keywords</div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.covered.map((s: string) => <span key={s} className="px-2 py-1 rounded-full border border-emerald-400/30 text-emerald-200 text-xs inline-flex items-center gap-1"><Check size={10} />{s}</span>)}
                    {analysis.covered.length === 0 && <span className="text-xs text-[var(--muted)]">No matched keywords found.</span>}
                  </div>
                </div>
              </div>
            )}

            <div className="glass rounded-2xl p-4">
              <div className="flex items-center justify-between mb-2 gap-2">
                <div>
                  <div className="text-sm text-cyan-200 font-medium">Tailored resume preview</div>
                  <div className="text-[11px] text-[var(--muted)]">Uses your real details, reordered for this JD.</div>
                </div>
                <div className="flex items-center gap-2">
                  {result?.document?.id && <DocumentDownloads id={result.document.id} />}
                  <button onClick={copyText} disabled={!content} className="px-2 py-1 rounded border border-[var(--border-soft)] text-xs text-[var(--muted)] hover:text-cyan-200 disabled:opacity-40 inline-flex items-center gap-1"><Copy size={12} />{copied ? 'Copied' : 'Copy'}</button>
                </div>
              </div>
              {!content ? <div className="text-sm text-[var(--muted)] rounded-lg border border-dashed border-[var(--border-soft)] p-4">Generate/check ATS to preview the tailored resume here.</div> : (
                <pre className="text-xs text-slate-300 whitespace-pre-wrap max-h-[26rem] overflow-auto bg-black/20 rounded p-3 border border-[var(--border-soft)]">{content}</pre>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'builder' && (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_1fr] gap-4">
          <div className="glass rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-cyan-100"><User size={16} /><span className="text-sm font-medium">Resume Builder</span></div>
                <div className="text-xs text-[var(--muted)] mt-1">Enter only real information. Save details, then generate/check against the JD.</div>
              </div>
              <button onClick={() => setTab('ats')} className="text-xs text-[var(--muted)] hover:text-cyan-200">Back to ATS Check</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input value={details.name} onChange={e => setField('name', e.target.value)} placeholder="Full name" className="px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
              <input value={details.location} onChange={e => setField('location', e.target.value)} placeholder="Location" className="px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
              <input value={details.email} onChange={e => setField('email', e.target.value)} placeholder="Email" className="px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
              <input value={details.phone} onChange={e => setField('phone', e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">Professional summary</div>
              <textarea value={details.summary} onChange={e => setField('summary', e.target.value)} rows={4} placeholder="2-3 lines about your role, strengths, and impact." className="w-full px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">Skills</div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {details.skills.map(s => (<span key={s} className="text-xs px-2 py-1 rounded-full bg-cyan-500/10 border border-cyan-400/20 text-cyan-100 inline-flex items-center gap-1">{s}<button onClick={() => setField('skills', details.skills.filter(x => x !== s))}><X size={11} /></button></span>))}
                {details.skills.length === 0 && <span className="text-xs text-[var(--muted)]">No skills added yet.</span>}
              </div>
              <div className="flex gap-2">
                <input value={skillInput} onChange={e => setSkillInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSkill() } }} placeholder="Add a skill (press Enter)" className="flex-1 px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
                <button onClick={addSkill} className="px-3 py-2 rounded-lg border border-cyan-400/30 text-cyan-200"><Plus size={14} /></button>
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">Links</div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {details.links.map(l => (<span key={l} className="text-xs px-2 py-1 rounded-full border border-cyan-400/20 text-cyan-100 inline-flex items-center gap-1">{l}<button onClick={() => setField('links', details.links.filter(x => x !== l))}><X size={11} /></button></span>))}
              </div>
              <div className="flex gap-2">
                <input value={linkInput} onChange={e => setLinkInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLink() } }} placeholder="LinkedIn / GitHub / portfolio URL" className="flex-1 px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
                <button onClick={addLink} className="px-3 py-2 rounded-lg border border-cyan-400/30 text-cyan-200"><Plus size={14} /></button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button onClick={saveDetails} disabled={busy} className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 inline-flex items-center gap-2"><Save size={14} />Save details</button>
              <button onClick={startScratch} disabled={busy} className="px-4 py-2 rounded-lg border border-amber-400/30 text-amber-200 hover:bg-amber-500/10 disabled:opacity-50 inline-flex items-center gap-2"><FileText size={14} />Start from scratch</button>
              {resumeDirty && <span className="text-xs text-amber-300">Unsaved changes</span>}
            </div>
          </div>

          <div className="space-y-4">
            <div className="glass rounded-2xl p-4 space-y-4">
              {entryForm('experience', 'Experience')}
              {entryForm('projects', 'Projects')}
              {entryForm('education', 'Education')}
            </div>
            <div className="glass rounded-2xl p-4">
              <div className="text-sm text-cyan-200 font-medium">Next step</div>
              <div className="text-sm text-[var(--muted)] mt-1">Save details, go back to ATS Check, paste the JD, and click <span className="text-cyan-200">Generate AI resume</span> or <span className="text-cyan-200">Check ATS score</span>.</div>
              <button onClick={() => setTab('ats')} className="mt-3 px-3 py-2 rounded-lg border border-cyan-400/30 text-cyan-200 hover:bg-cyan-500/10 inline-flex items-center gap-2"><Target size={14} />Go to ATS Check</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
