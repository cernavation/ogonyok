'use client'

import type { ReactNode } from 'react'

export type EmptyStateProps = {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-3xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] ${className}`}
    >
      {icon && (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#d76737]/15 text-[#d76737]">
          {icon}
        </div>
      )}
      <h3 className="text-[18px] font-bold text-[var(--text-primary)] tracking-tight">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-[14px] text-[var(--text-secondary)] leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
