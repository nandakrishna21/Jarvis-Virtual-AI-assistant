import { Download } from 'lucide-react'

type Props = {
  id: number
  basePath?: 'resume-generator' | 'documents'
  compact?: boolean
}

const FORMATS = ['docx', 'pdf', 'txt'] as const

export default function DocumentDownloads({ id, basePath = 'resume-generator', compact = false }: Props) {
  return (
    <span className="inline-flex items-center gap-1">
      {FORMATS.map((fmt) => (
        <a
          key={fmt}
          href={`/api/${basePath}/${id}/download?format=${fmt}`}
          download
          title={`Download ${fmt.toUpperCase()}`}
          className={compact
            ? 'px-1.5 py-0.5 rounded border border-cyan-400/25 text-cyan-200 text-[10px] uppercase hover:bg-cyan-500/10'
            : 'px-2 py-1 rounded border border-cyan-400/30 text-cyan-200 inline-flex items-center gap-1 hover:bg-cyan-500/10'}
        >
          {!compact && <Download size={11} />}
          {fmt}
        </a>
      ))}
    </span>
  )
}
