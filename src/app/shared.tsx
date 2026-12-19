import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ruleById, type Rule } from '@/engine/rules.ts'

export function Section({ id, eyebrow, title, lead, children, className }: { id?: string; eyebrow: string; title: string; lead?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn('border-t border-line py-14', className)}>
      <p className="font-mono text-[13px] text-faint">{eyebrow}</p>
      <h2 className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.01em]">{title}</h2>
      {lead && <p className="mt-2 max-w-[760px] text-[16px] text-muted">{lead}</p>}
      <div className="mt-7">{children}</div>
    </section>
  )
}

export const actLabel = (act: string) => (act === 'ITA1961' ? 'Income-tax Act 1961' : act === 'ITA2025' ? 'Income-tax Act 2025' : act)
export const actShort = (act: string) => (act === 'ITA1961' ? '1961 Act' : act === 'ITA2025' ? '2025 Act' : act)

export function Status({ status }: { status: string }) {
  const tone = status === 'enacted' ? 'text-good' : 'text-warn'
  return <span className={cn('text-[13px] font-medium', tone)}>{status}</span>
}

export function RuleChip({ id }: { id: string }) {
  return <span className="rounded border border-line bg-wash px-1.5 py-px font-mono text-[12px] text-muted">{id}</span>
}

export function RuleCard({ rule }: { rule: Rule }) {
  const src = rule.sources[0]
  return (
    <div className="rounded-lg border border-line bg-white px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-[13px] text-ink">{rule.id}</span>
        <Status status={rule.status} />
      </div>
      <p className="mt-1 text-[14px] font-medium">
        {!rule.section ? (
          <>
            {actShort(rule.act)}, <span className="text-warn">section not verified</span>
          </>
        ) : /^\d/.test(rule.section) ? (
          `${actShort(rule.act)}, section ${rule.section}`
        ) : (
          rule.section
        )}
      </p>
      <p className="font-mono text-[12px] text-faint">
        {rule.effectiveFrom} → {rule.effectiveTo ?? 'open'}
      </p>
      <p className="mt-1.5 text-[14px] text-muted">{rule.summary}</p>
      {src && (
        <a className="mt-1.5 block truncate text-[13px] text-accent underline-offset-2 hover:underline" href={src.url} target="_blank" rel="noreferrer">
          {src.title}
        </a>
      )}
    </div>
  )
}

export const ruleOrNull = (id: string) => ruleById(id) ?? null

export const pctCI = (x: { k: number; n: number; p?: number; ci: [number, number] } | null | undefined) =>
  x ? `${Math.round((x.ci[0] ?? 0) * 100)}–${Math.round((x.ci[1] ?? 0) * 100)}%` : '–'
export const pct = (x: { k: number; n: number } | null | undefined) => (x && x.n ? `${((x.k / x.n) * 100).toFixed(x.k === x.n || x.k === 0 ? 0 : 1)}%` : '–')
