import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** True once the element has scrolled into view, and it stays true. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (!ref.current) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        setSeen(true)
        observer.disconnect()
      },
      { threshold: 0.3 },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, seen] as const
}

/** Chart lines inside draw in once, the first time they are seen (the rules are in index.css). */
export function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  return <div ref={ref} className={`reveal ${seen ? 'seen' : ''} ${className}`}>{children}</div>
}

const COUNT_MS = 900
const COUNT_FROM = 0.5 // start halfway, so a zero is never shown

/**
 * A headline number. The real value is on the page from the first paint. In a normal browser it
 * counts up once, when it scrolls into view. Later changes show straight away.
 */
export function CountUp({ value, format }: { value: number; format: (value: number) => string }) {
  const [ref, seen] = useSeen<HTMLSpanElement>()
  const [share, setShare] = useState<number | null>(null) // share of the value shown while counting
  useEffect(() => {
    if (!seen || reducedMotion() || navigator.webdriver || document.hidden) return
    let frame = 0
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      if (t === 1) return setShare(null)
      setShare(1 - (1 - COUNT_FROM) * (1 - t) ** 3)
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    // If the browser stops drawing frames (a hidden tab), still end on the real value.
    const finish = setTimeout(() => {
      cancelAnimationFrame(frame)
      setShare(null)
    }, COUNT_MS + 200)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(finish)
    }
  }, [seen])
  const counting = share !== null
  return (
    <span ref={ref} className="relative inline-block whitespace-nowrap">
      {/* Always the real value: it holds the space and is what screen readers read. */}
      <span className={counting ? 'opacity-0' : ''}>{format(value)}</span>
      {counting && <span aria-hidden className="absolute inset-0">{format(value * share)}</span>}
    </span>
  )
}
