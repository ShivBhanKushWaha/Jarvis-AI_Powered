import { useState } from 'react'

/** A small editable table (contacts, corrected words). */
const PairList = <T extends object>(p: {
  items: T[]
  fields: { key: keyof T & string; label: string; need?: boolean }[]
  onChange: (items: T[]) => void
}): React.JSX.Element => {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const ready = p.fields.every((f) => !f.need || draft[f.key]?.trim())
  const add = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!ready) return
    const item = Object.fromEntries(
      p.fields.map((f) => [f.key, draft[f.key]?.trim() ?? '']).filter(([, v]) => v)
    ) as T
    p.onChange([...p.items, item])
    setDraft({})
  }
  return (
    <div className="pairs">
      {p.items.map((item, i) => (
        <div className="pair" key={i}>
          <span>
            {p.fields
              .map((f) => String(item[f.key] ?? ''))
              .filter(Boolean)
              .join('  →  ')}
          </span>
          <button className="link" onClick={() => p.onChange(p.items.filter((_, k) => k !== i))}>
            Remove
          </button>
        </div>
      ))}
      <form className="pair-form" onSubmit={add}>
        {p.fields.map((f) => (
          <input
            key={f.key}
            placeholder={f.label}
            aria-label={f.label}
            value={draft[f.key] ?? ''}
            onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
          />
        ))}
        <button disabled={!ready}>Add</button>
      </form>
    </div>
  )
}

export default PairList
