import type { ReactNode } from 'react'
import { cx } from './ui'

export function SettingsBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="display m-0 mb-2 text-[16px]">{title}</h3>
      <div className="space-y-2">{children}</div>
    </section>
  )
}

export function SettingsPanel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-2xl bg-paper p-3.5', className)}>{children}</div>
}
