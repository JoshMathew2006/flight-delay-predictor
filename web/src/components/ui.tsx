import type { ReactNode } from 'react'
import { Reveal } from '../lib/motion'

export function Num({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono tabular-nums ${className}`}>{children}</span>
}

/** Plain words first, then anything from the first "(" on in smaller muted text. */
export function Label({ text }: { text: string }) {
  const at = text.indexOf(' (')
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)} <span className="whitespace-nowrap text-[0.8em] font-normal tracking-normal text-muted">{text.slice(at + 1)}</span>
    </>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="eyebrow">{children}</p>
}

export function PageTitle({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <div className="max-w-3xl pb-14 pt-14 sm:pb-20 sm:pt-20">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1 className="display mt-4 text-5xl sm:text-7xl">{title}</h1>
      <div className="mt-6 text-lg leading-relaxed text-muted">{children}</div>
    </div>
  )
}

export function Section({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string
  title: string
  intro?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="border-t border-line py-14 sm:py-20">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="display mt-3 text-3xl sm:text-4xl"><Label text={title} /></h2>
      {intro && <div className="mt-4 max-w-2xl leading-relaxed text-muted">{intro}</div>}
      <div className="mt-10">{children}</div>
    </section>
  )
}

/** A chart with its title. `sub` says what is measured. */
export function Figure({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-5">
        <h3 className="font-medium"><Label text={title} /></h3>
        {sub && <p className="mt-1 text-sm text-faint">{sub}</p>}
      </figcaption>
      <Reveal>{children}</Reveal>
    </figure>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-8 max-w-2xl text-sm leading-relaxed text-faint">{children}</p>
}

export function Loading() {
  return <p className="py-10 text-sm text-faint">Loading…</p>
}

/** Shown while a file loads, or if it cannot be loaded. */
export function Pending({ failed }: { failed?: boolean }) {
  if (!failed) return <Loading />
  return (
    <div className="py-10">
      <p>This data could not be loaded.</p>
      <p className="mt-2 text-sm text-muted">
        Try reloading the page. If you are running the site yourself, first run{' '}
        <code className="font-mono text-ink">python programs/15_export_web_data.py</code> from the project root.
      </p>
    </div>
  )
}

export function Tag({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return (
    <span className={`whitespace-nowrap font-mono text-xs font-medium uppercase tracking-widest ${accent ? 'text-accent' : 'text-ink'}`}>
      {children}
    </span>
  )
}

/** A row of buttons where one is always selected. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: [T, ReactNode][]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-6 gap-y-1">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
          className={`border-b py-2 text-left text-sm ${
            key === value ? 'border-accent text-ink' : 'border-transparent text-muted hover:border-faint hover:text-ink'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export const inputClass =
  'mt-1 block h-11 w-full border-b border-line bg-bg text-base text-ink hover:border-faint'

export function Select({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: [string, string][]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="block min-w-0">
      <span className="eyebrow">{label}</span>
      <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

/** First column is text; the rest are right-aligned numbers unless listed in `text`. */
export function Table({ head, rows, text = [] }: { head: string[]; rows: ReactNode[][]; text?: number[] }) {
  const isText = (column: number) => column === 0 || text.includes(column)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-faint">
            {head.map((title, i) => (
              <th key={title} scope="col" className={`whitespace-nowrap py-2.5 pr-6 font-normal last:pr-0 ${isText(i) ? 'text-left' : 'text-right'}`}>
                <Label text={title} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-line last:border-0">
              {row.map((cell, i) => (
                <td key={i} className={`whitespace-nowrap py-2.5 pr-6 last:pr-0 ${isText(i) ? 'text-left' : 'text-right font-mono tabular-nums'}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A table that turns into stacked label and value pairs on phones, so nothing is cut off. */
export function StackedTable({ head, rows, text = [] }: { head: string[]; rows: ReactNode[][]; text?: number[] }) {
  return (
    <>
      <div className="hidden md:block"><Table head={head} rows={rows} text={text} /></div>
      <ul className="border-b border-line md:hidden">
        {rows.map((row, r) => (
          <li key={r} className="border-t border-line py-5 text-sm">
            <p className="text-base">{row[0]}</p>
            <dl className="mt-3 space-y-2">
              {row.slice(1).map((cell, i) => (
                <div key={head[i + 1]} className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted"><Label text={head[i + 1]} /></dt>
                  <dd className={`text-right ${text.includes(i + 1) ? '' : 'whitespace-nowrap font-mono tabular-nums'}`}>{cell}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}

export function TableToggle(props: { head: string[]; rows: ReactNode[][]; text?: number[] }) {
  return (
    <details className="mt-8">
      <summary className="w-fit text-sm text-muted hover:text-ink">View as table</summary>
      <div className="mt-3 max-h-96 overflow-y-auto border-y border-line">
        <Table {...props} />
      </div>
    </details>
  )
}
