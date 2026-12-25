/** A row of buttons of which one is on. */
export function Pick<T extends string | number>({
  legend,
  shown = true,
  value,
  options,
  onPick,
  id,
  columns,
  disabled,
}: {
  legend: string
  /** Whether the legend is written out. It is always read out. */
  shown?: boolean
  value: T
  options: readonly (readonly [value: T, name: string])[]
  onPick: (value: T) => void
  id?: string
  /** Lines of this many, for longer names. */
  columns?: number
  disabled?: boolean
}) {
  return (
    <fieldset disabled={disabled} className={shown ? 'pick named' : 'pick'}>
      <legend>{legend}</legend>
      <div style={columns ? { display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)` } : undefined}>
        {options.map(([option, name]) => (
          <button
            key={option}
            id={id && `${id}-${option}`}
            type="button"
            aria-pressed={option === value}
            onClick={() => onPick(option)}
          >
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function Tick({
  name,
  on,
  onChange,
  disabled,
}: {
  name: string
  on: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="tick">
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {name}
    </label>
  )
}
