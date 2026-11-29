'use client'

import React from 'react'
import { Flame, Mail, ShieldCheck, FileText, ExternalLink } from 'lucide-react'
import Link from 'next/link'

export function AboutPanel() {
  return (
    <div className="p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
        <div className="w-12 h-12 rounded-2xl bg-[#d76737] text-black flex items-center justify-center shrink-0">
          <Flame size={24} fill="currentColor" strokeWidth={1.8} />
        </div>
        <div className="min-w-0">
          <div className="text-[15px] font-bold text-[var(--text-primary)]">Winlog</div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">Winlog · v1.0</div>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
        <a
          href="mailto:support@winlog.life"
          className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--bg-hover)] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Mail size={16} className="text-[#d76737] shrink-0" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">Поддержка Winlog</div>
              <div className="text-[12px] text-[var(--text-secondary)] truncate">support@winlog.life</div>
            </div>
          </div>
          <ExternalLink size={14} className="text-[var(--text-secondary)] shrink-0" />
        </a>

        <Link
          href="/legal"
          className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--bg-hover)] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText size={16} className="text-[var(--text-secondary)] shrink-0" />
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
              Правовая информация и конфиденциальность
            </span>
          </div>
          <ExternalLink size={14} className="text-[var(--text-secondary)] shrink-0" />
        </Link>

        <div className="flex items-center gap-2.5 px-4 py-3 text-[12px] text-[var(--text-secondary)]">
          <ShieldCheck size={15} className="text-emerald-500 shrink-0" />
          <span>Твои записи приватны по умолчанию и хранятся под защитой твоего аккаунта.</span>
        </div>
      </div>
    </div>
  )
}
