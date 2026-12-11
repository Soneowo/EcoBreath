import type { SVGProps } from 'react'

/** The EcoBreath air-current “e” and new-leaf mark; shared with the app icon. */
export function EcoBreathMark({ title, ...props }: SVGProps<SVGSVGElement> & { title?: string }) {
  return <svg viewBox="0 0 100 100" fill="none" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} {...props}>
    {title && <title>{title}</title>}
    <rect width="100" height="100" rx="25" fill="#184e43" />
    <path d="M73 48H29C31 34 41 27 53 27C65 27 73 35 73 48M29 48C28 65 39 76 54 76C65 76 72 70 77 62" stroke="#f1f5e8" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M68 18C80 17 88 23 83 35C75 36 68 30 68 18Z" fill="#b4d28a" />
  </svg>
}
