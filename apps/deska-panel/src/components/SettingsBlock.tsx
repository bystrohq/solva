import type { ReactNode } from 'react'
import { cx } from './ui'

export function SettingsBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-line pb-3.5 last:border-b-0 last:pb-1">
      <h3 className="display m-0 mb-2 text-[14px]">{title}</h3>
      <div className="space-y-2">{children}</div>
    </section>
  )
}

export function SettingsPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cx('rounded-[12px] border border-line bg-card p-3', className)}>{children}</div>
  )
}
