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

/** A headline number that counts up from zero once. Later changes show straight away. */
export function CountUp({ value, format }: { value: number; format: (value: number) => string }) {
  const [ref, seen] = useSeen<HTMLSpanElement>()
  const [progress, setProgress] = useState(() => (reducedMotion() ? 1 : 0))
  useEffect(() => {
    if (!seen || reducedMotion()) return
    let frame = 0
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      setProgress(1 - (1 - t) ** 3)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [seen])
  const final = format(value)
  return (
    <span ref={ref} className="relative inline-block whitespace-nowrap">
      <span className="sr-only">{final}</span>
      {/* The hidden final value holds the space, so nothing shifts while counting. */}
      <span aria-hidden className="invisible">{final}</span>
      <span aria-hidden className="absolute inset-0">{progress === 1 ? final : format(value * progress)}</span>
    </span>
  )
}
