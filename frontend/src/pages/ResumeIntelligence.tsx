import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, uploadFile } from '../services/api'
import { FileUser, Upload, RefreshCw, Plus, X, Save, AlertTriangle, Check, Target, Trash2, ArrowRight, Sparkles } from 'lucide-react'

export default function ResumeIntelligence() {
  const navigate = useNavigate()
  const [resumes, setResumes] = useState<any[]>([])
  const [activeId, setActiveId] = useState<number|null>(null)
  const [profile, setProfile] = useState<any>(null)
  const [file, setFile] = useState<File|null>(null)
  const [msg, setMsg] = useState<string|null>(null)
  const [busy, setBusy] = useState(false)
  const [skillInput, setSkillInput] = useState('')
  const [skillDraft, setSkillDraft] = useState<string[]>([])
  const [textDraft, setTextDraft] = useState('')
  const [dirty, setDirty] = useState(false)
  const [jd, setJd] = useState('')
  const [ats, setAts] = useState<any>(null)
  const [atsBusy, setAtsBusy] = useState(false)

  async function load() {
    try {
      const r = await api.get<any>('/resumes')
      setResumes(r?.resumes || [])
      const nextActive = r?.active_id ?? (r?.resumes?.[0]?.id ?? null)
      setActiveId(nextActive)
      const current = (r?.resumes || []).find((x:any)=>x.id === nextActive)
      if (current) { setSkillDraft(current.skills || []); setTextDraft(current.text_preview || ''); setDirty(false) }
    } catch {}
    try { const p = await api.get<any>('/profile'); setProfile(p) } catch {}
  }
  useEffect(()=>{ const t = setTimeout(() => { void load() }, 0); return () => clearTimeout(t) }, [])

  async function upload() {
    if (!file) return
    setBusy(true); setMsg(null)
    try {
      const r = await uploadFile<any>('/resumes/upload', file)
      if (r?.error) setMsg(r.error); else { setMsg(`Resume uploaded. ${r?.skills?.length || 0} skills detected.`); setFile(null); await load() }
    } catch(e:any){ setMsg(e?.message||'Upload failed') }
    finally { setBusy(false) }
  }

  function addSkill() {
    const value = skillInput.trim().toLowerCase()
    if (!value || skillDraft.includes(value)) { setSkillInput(''); return }
    setSkillDraft([...skillDraft, value]); setSkillInput(''); setDirty(true)
  }

  function removeSkill(s: string) {
    setSkillDraft(skillDraft.filter(x => x !== s)); setDirty(true)
  }

  async function saveSkills() {
    if (!activeId) return
    setBusy(true); setMsg(null)
    try {
      await api.put(`/resumes/${activeId}`, { extracted_skills: skillDraft.join(',') })
      setMsg('Skills saved. Job matching and ATS checks now use this list.')
      setDirty(false)
      await load()
    } catch(e:any){ setMsg(e?.message||'Save failed') }
    finally { setBusy(false) }
  }

  async function saveText() {
    if (!activeId) return
    setBusy(true); setMsg(null)
    try {
      const r = await api.put<any>(`/resumes/${activeId}`, { raw_text: textDraft })
      setMsg(`Text saved. ${r?.skill_count ?? 0} skills detected.`)
      setDirty(false)
      await load()
    } catch(e:any){ setMsg(e?.message||'Save failed') }
    finally { setBusy(false) }
  }

  async function activate(id: number) {
    setBusy(true); setMsg(null)
    try {
      await api.post(`/resumes/${id}/activate`)
      setMsg('This resume is now active for matching and ATS checks.')
      await load()
    } catch(e:any){ setMsg(e?.message||'Could not activate') }
    finally { setBusy(false) }
  }

  async function removeResume(id: number) {
    if (!window.confirm('Delete this resume version?')) return
    setBusy(true); setMsg(null)
    try {
      await api.del(`/resumes/${id}`)
      setMsg('Resume removed.')
      await load()
    } catch(e:any){ setMsg(e?.message||'Could not delete resume') }
    finally { setBusy(false) }
  }

  async function checkAts() {
    if (!jd.trim()) { setMsg('Paste a job description to check ATS score.'); return }
    setAtsBusy(true); setMsg(null)
    try {
      const r = await api.post<any>('/resume-generator/preview', { jd })
      if (r?.error) { setMsg(r.error); setAts(null) }
      else { setAts(r); setMsg(`ATS score ${Math.round(r?.analysis?.coverage_pct || 0)}%. Missing ${r?.analysis?.gaps?.length || 0} keyword(s).`) }
    } catch(e:any){ setMsg(e?.message||'ATS check failed') }
    finally { setAtsBusy(false) }
  }

  const active = resumes.find(r => r.id === activeId) || resumes[0]
  const score = ats?.analysis ? Math.round(ats.analysis.coverage_pct) : null
  const tone = score === null ? 'text-[var(--muted)]' : score >= 75 ? 'text-emerald-300' : score >= 50 ? 'text-amber-300' : 'text-red-300'
  const bar = score === null ? 'bg-slate-500/30' : score >= 75 ? 'bg-emerald-400' : score >= 50 ? 'bg-amber-400' : 'bg-red-400'

  return (
    <div className="space-y-4">
      <div className="glass-strong rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-cyan-100"><FileUser size={18}/><h1 className="text-lg font-semibold">Resume Intelligence</h1></div>
            <p className="text-sm text-[var(--muted)] mt-1">Upload your resume, keep skills accurate, and run a quick ATS keyword check against any job description.</p>
          </div>
          <button onClick={() => navigate('/resume-generator')} className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-sm text-cyan-100 hover:bg-cyan-500/20">
            Open full ATS checker <ArrowRight size={14}/>
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
          <div className="rounded-xl border border-[var(--border-soft)] bg-black/20 p-3"><div className="text-[var(--muted)]">Active resume</div><div className="mt-1 text-slate-100 truncate">{active ? `#${active.id}` : 'None'}</div></div>
          <div className="rounded-xl border border-[var(--border-soft)] bg-black/20 p-3"><div className="text-[var(--muted)]">Skills</div><div className="mt-1 text-xl text-cyan-100 font-semibold">{skillDraft.length}</div></div>
          <div className="rounded-xl border border-[var(--border-soft)] bg-black/20 p-3"><div className="text-[var(--muted)]">Text length</div><div className="mt-1 text-xl text-cyan-100 font-semibold">{active?.text_length ?? 0}</div></div>
          <div className="rounded-xl border border-[var(--border-soft)] bg-black/20 p-3"><div className="text-[var(--muted)]">Versions</div><div className="mt-1 text-xl text-cyan-100 font-semibold">{resumes.length}</div></div>
        </div>
        {msg && <div className="mt-3 text-sm text-slate-200">{msg}</div>}
      </div>

      {active?.looks_stub && (
        <div className="glass rounded-2xl p-4 border border-amber-400/30 flex items-start gap-3">
          <AlertTriangle size={18} className="text-amber-300 mt-0.5"/>
          <div className="text-sm">
            <div className="text-amber-200">This resume has very little extracted text ({active.text_length} chars)</div>
            <div className="text-[var(--muted)] mt-1">Upload the real file or paste the full resume text below, then save it so matching and ATS checks are accurate.</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1.1fr_.9fr] gap-4">
        <div className="space-y-4">
          <div className="glass rounded-2xl p-4">
            <div className="text-sm text-cyan-200 mb-3">Upload resume</div>
            <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
              <input type="file" accept=".pdf,.docx,.txt" onChange={e=>setFile(e.target.files?.[0]||null)} className="text-sm text-slate-300 flex-1" />
              <button onClick={upload} disabled={!file||busy} className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 inline-flex items-center gap-2 justify-center"><Upload size={14}/>{busy?'Working...':'Upload & analyze'}</button>
              <button onClick={load} className="px-3 py-2 rounded-lg border border-[var(--border-soft)] text-[var(--muted)] hover:text-cyan-200 inline-flex items-center gap-2 justify-center"><RefreshCw size={14}/>Refresh</button>
            </div>
            <div className="mt-2 text-xs text-[var(--muted)]">Supported: PDF, DOCX, TXT. The uploaded resume becomes active for job matching.</div>
          </div>

          <div className="glass rounded-2xl p-4">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <div className="text-sm text-cyan-200">Quick ATS check</div>
                <div className="text-xs text-[var(--muted)] mt-1">Paste a JD to see score and missing keywords for the active resume.</div>
              </div>
              <div className={`text-3xl font-semibold ${tone}`}>{score ?? '--'}<span className="text-base text-[var(--muted)]">%</span></div>
            </div>
            <textarea value={jd} onChange={e=>setJd(e.target.value)} rows={7} placeholder="Paste job description here..." className="w-full text-xs text-slate-200 bg-black/20 rounded p-3 border border-[var(--border-soft)] font-mono" />
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={checkAts} disabled={atsBusy || !jd.trim()} className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 inline-flex items-center gap-2"><Target size={14}/>{atsBusy ? 'Checking...' : 'Check ATS score'}</button>
              <button onClick={() => navigate('/resume-generator')} className="px-4 py-2 rounded-lg border border-[var(--border-soft)] text-[var(--muted)] hover:text-cyan-200 inline-flex items-center gap-2"><Sparkles size={14}/>Build tailored resume</button>
            </div>
            {ats?.analysis && (
              <div className="mt-4 space-y-3">
                <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className={`h-full rounded-full ${bar}`} style={{ width: `${score ?? 0}%` }} /></div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg border border-[var(--border-soft)] bg-black/20 p-2.5"><div className="text-[var(--muted)]">JD keywords</div><div className="mt-1 text-lg text-slate-100">{ats.analysis.jd_skills?.length ?? 0}</div></div>
                  <div className="rounded-lg border border-emerald-400/20 bg-emerald-500/5 p-2.5"><div className="text-emerald-300/90">Matched</div><div className="mt-1 text-lg text-emerald-200">{ats.analysis.covered?.length ?? 0}</div></div>
                  <div className="rounded-lg border border-amber-400/20 bg-amber-500/5 p-2.5"><div className="text-amber-300/90">Missing</div><div className="mt-1 text-lg text-amber-200">{ats.analysis.gaps?.length ?? 0}</div></div>
                </div>
                <div className="text-xs">
                  <div className="text-emerald-300 mb-1.5 inline-flex items-center gap-1"><Check size={11}/> Matched keywords</div>
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {(ats.analysis.covered || []).map((s:string)=> <span key={s} className="px-2 py-0.5 rounded-full border border-emerald-400/30 text-emerald-200">{s}</span>)}
                    {(ats.analysis.covered || []).length===0 && <span className="text-[var(--muted)]">No matched keywords.</span>}
                  </div>
                  <div className="text-amber-300 mb-1.5 inline-flex items-center gap-1"><AlertTriangle size={11}/> Missing keywords</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(ats.analysis.gaps || []).map((s:string)=> <span key={s} className="px-2 py-0.5 rounded-full border border-amber-400/30 text-amber-200">{s}</span>)}
                    {(ats.analysis.gaps || []).length===0 && <span className="text-emerald-200">No missing keywords.</span>}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="glass rounded-2xl p-4">
            <div className="text-sm text-cyan-200 mb-3">Active resume skills</div>
            {!active ? <div className="text-sm text-[var(--muted)]">No resume uploaded yet.</div> : (
              <div className="space-y-3">
                <div className="text-xs text-[var(--muted)] break-all">{active.file_path}</div>
                <div className="flex flex-wrap gap-1.5">
                  {skillDraft.map(s => (
                    <span key={s} className="text-xs px-2 py-1 rounded-full bg-cyan-500/10 border border-cyan-400/20 text-cyan-100 inline-flex items-center gap-1">
                      {s}
                      <button onClick={()=>removeSkill(s)} className="hover:text-red-300" title="remove"><X size={11}/></button>
                    </span>
                  ))}
                  {skillDraft.length===0 && <span className="text-xs text-[var(--muted)]">No skills yet. Add them below or save resume text.</span>}
                </div>
                <div className="flex gap-2">
                  <input value={skillInput} onChange={e=>setSkillInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSkill() } }}
                    placeholder="add a skill (e.g. fastapi)"
                    className="flex-1 px-3 py-2 rounded-lg text-sm bg-black/20 border border-[var(--border-soft)]" />
                  <button onClick={addSkill} className="px-3 py-2 rounded-lg border border-cyan-400/30 text-cyan-200 inline-flex items-center gap-1.5"><Plus size={14}/>Add</button>
                  <button onClick={saveSkills} disabled={busy || !dirty} className="px-3 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 disabled:opacity-40 inline-flex items-center gap-1.5"><Save size={14}/>Save</button>
                </div>
                <div>
                  <div className="text-xs text-[var(--muted)] mb-1">Resume text (paste full text if extraction missed anything)</div>
                  <textarea value={textDraft} onChange={e=>{ setTextDraft(e.target.value); setDirty(true) }}
                    rows={8}
                    className="w-full text-xs text-slate-300 bg-black/20 rounded p-3 border border-[var(--border-soft)] font-mono" />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button onClick={saveText} disabled={busy} className="px-3 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 disabled:opacity-40 inline-flex items-center gap-1.5"><Save size={14}/>Save text & re-detect skills</button>
                    {dirty && <span className="self-center text-xs text-amber-300">Unsaved changes</span>}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="glass rounded-2xl p-4">
            <div className="text-sm text-cyan-200 mb-3">Profile & target roles</div>
            {!profile ? <div className="text-sm text-[var(--muted)]">Loading profile...</div> : (
              <div className="space-y-3 text-sm">
                <div><div className="text-xs text-[var(--muted)]">Name</div><div className="text-slate-100">{profile.name}</div></div>
                <div><div className="text-xs text-[var(--muted)]">Location</div><div className="text-slate-100">{profile.location}</div></div>
                <div><div className="text-xs text-[var(--muted)]">Target roles</div><div className="flex flex-wrap gap-1.5 mt-1">{(profile.target_categories||[]).map((r:string)=><span key={r} className="text-xs px-2 py-1 rounded-full border border-[var(--border-soft)] text-slate-200">{r}</span>)}</div></div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div><div className="text-[var(--muted)]">Markets</div><div className="text-slate-200 mt-0.5">{(profile.markets||[]).join(', ') || '--'}</div></div>
                  <div><div className="text-[var(--muted)]">Work modes</div><div className="text-slate-200 mt-0.5">{(profile.work_modes||[]).join(', ') || '--'}</div></div>
                  <div><div className="text-[var(--muted)]">Employment</div><div className="text-slate-200 mt-0.5">{(profile.employment_types||[]).join(', ') || '--'}</div></div>
                  <div><div className="text-[var(--muted)]">Experience</div><div className="text-slate-200 mt-0.5">{(profile.experience_levels||[]).join(', ') || '--'}</div></div>
                </div>
                <div className="text-xs text-[var(--muted)]">Edit profile details in Settings. Resume skills shown here come from the uploaded resume.</div>
              </div>
            )}
          </div>

          <div className="glass rounded-2xl p-4">
            <div className="text-sm text-cyan-200 mb-3">Resume versions</div>
            <div className="space-y-2 max-h-[28rem] overflow-auto">
              {resumes.map(r=> (
                <div key={r.id} className={`text-xs p-3 rounded-lg border bg-black/20 ${r.id === active?.id ? 'border-cyan-400/30' : 'border-[var(--border-soft)]'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-slate-200">#{r.id} ? {r.skill_count} skills ? {r.text_length} chars</div>
                      <div className="text-[var(--muted)] truncate mt-0.5 max-w-[260px]">{r.file_path}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {r.id === active?.id ? <span className="inline-flex items-center gap-1 text-emerald-300"><Check size={11}/> active</span> :
                        <button onClick={()=>activate(r.id)} className="px-2 py-1 rounded border border-cyan-400/30 text-cyan-200 hover:bg-cyan-500/10">Set active</button>}
                      <button onClick={()=>removeResume(r.id)} className="p-1.5 rounded border border-red-400/20 text-red-300 hover:bg-red-500/10" title="Delete resume"><Trash2 size={12}/></button>
                    </div>
                  </div>
                </div>
              ))}
              {resumes.length===0 && <div className="text-xs text-[var(--muted)]">No resumes yet. Upload one above.</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
