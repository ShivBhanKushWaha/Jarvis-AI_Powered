/** One setting: name and explanation left, its control right. */
export const Row = (p: {
  title: string
  hint?: string
  children?: React.ReactNode
}): React.JSX.Element => (
  <div className="row">
    <div className="row-text">
      <span>{p.title}</span>
      {p.hint && <small>{p.hint}</small>}
    </div>
    {p.children && <div className="row-control">{p.children}</div>}
  </div>
)

export const Toggle = (p: {
  title: string
  hint?: string
  value: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}): React.JSX.Element => (
  <Row title={p.title} hint={p.hint}>
    <button
      role="switch"
      aria-checked={p.value}
      aria-label={p.title}
      disabled={p.disabled}
      className={`toggle ${p.value ? 'on' : ''}`}
      onClick={() => p.onChange(!p.value)}
    >
      <span />
    </button>
  </Row>
)
