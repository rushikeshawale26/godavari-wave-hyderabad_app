import { useLayoutEffect } from 'react'

export function PageReady() {
  useLayoutEffect(() => {
    const loader = document.getElementById('site-loading')
    if (!loader) return
    loader.setAttribute('aria-hidden', 'true')
    loader.classList.add('pointer-events-none', 'opacity-0')
    const animations = loader.getAnimations().filter(
      animation => animation instanceof CSSTransition && animation.transitionProperty === 'opacity',
    )
    void Promise.allSettled(animations.map(animation => animation.finished))
      .then(() => loader.remove())
  }, [])
  return null
}

export function Skeleton({ label }: { label: string }) {
  return (
    <div role="status" className="mx-auto grid w-full max-w-5xl gap-4 px-6 py-8 motion-safe:animate-pulse">
      <span className="sr-only">{label}</span>
      <div className="h-6 w-1/3 rounded-lg bg-blue-100 dark:bg-slate-700" />
      <div className="h-24 rounded-2xl bg-blue-50 dark:bg-slate-800" />
      <div className="h-24 rounded-2xl bg-blue-50 dark:bg-slate-800" />
    </div>
  )
}
