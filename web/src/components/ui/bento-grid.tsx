import type { ReactNode } from 'react'

import { cn } from '../../lib/utils'

export function BentoGrid({
  className,
  children,
}: {
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      className={cn(
        'grid auto-rows-[minmax(12rem,auto)] grid-cols-1 gap-4 md:grid-cols-3 xl:auto-rows-[15rem]',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function BentoGridItem({
  className,
  title,
  description,
  header,
  icon,
}: {
  className?: string
  title?: ReactNode
  description?: ReactNode
  header?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div
      className={cn(
        'group/bento relative row-span-1 flex flex-col justify-between overflow-hidden rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.03))] p-5 shadow-[0_20px_80px_rgba(0,0,0,0.34)] backdrop-blur-xl transition duration-300 hover:-translate-y-0.5 hover:border-[rgba(119,229,213,0.35)]',
        className,
      )}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(110,255,230,0.12),transparent_42%)] opacity-0 transition duration-300 group-hover/bento:opacity-100" />
      <div className="relative z-10">{header}</div>
      <div className="relative z-10 mt-5 transition duration-300 group-hover/bento:translate-x-1">
        {icon}
        <div className="mt-3 text-lg font-semibold tracking-[-0.02em] text-[var(--text-strong)]">
          {title}
        </div>
        <div className="mt-2 max-w-xl text-sm leading-6 text-[var(--text-soft)]">
          {description}
        </div>
      </div>
    </div>
  )
}