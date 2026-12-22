import { useEffect, useRef } from 'react'
import { drawCelHeroes, type HeroScene, heroScale, preloadCelHeroes } from '../renderer/celHeroes'

/** Decoration for wide Cel menus. `menu` is the width their middle column needs. */
export function MenuHeroes({ scene = 'launch', menu }: { scene?: HeroScene; menu?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let raf = 0
    let start = -1
    let painted = -1
    let disposed = false

    const frame = (now: number) => {
      const still = motion?.matches ?? false
      if (start < 0) start = now
      // The game's own 30 drawings a second.
      const tick = still ? 0 : Math.floor((now - start) / 33)
      if (painted !== tick) {
        painted = tick
        const { clientWidth: width, clientHeight: height } = canvas
        const density = Math.min(2, window.devicePixelRatio || 1)
        const [w, h] = [Math.round(width * density), Math.round(height * density)]
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w
          canvas.height = h
        }
        ctx.setTransform(density, 0, 0, density, 0, 0)
        drawCelHeroes(ctx, width, height, tick, still, scene, menu)
      }
      if (!still && heroScale(canvas.clientWidth, canvas.clientHeight, menu)) raf = requestAnimationFrame(frame)
    }
    const refresh = () => {
      if (disposed || !heroScale(canvas.clientWidth, canvas.clientHeight, menu)) return
      void preloadCelHeroes().then(() => {
        if (disposed) return
        cancelAnimationFrame(raf)
        painted = -1
        raf = requestAnimationFrame(frame)
      })
    }
    refresh()
    window.addEventListener('resize', refresh)
    canvas.addEventListener('contextrestored', refresh)
    motion?.addEventListener?.('change', refresh)
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', refresh)
      canvas.removeEventListener('contextrestored', refresh)
      motion?.removeEventListener?.('change', refresh)
    }
  }, [scene, menu])
  return <canvas ref={ref} className="menu-heroes" data-testid="menu-heroes" data-scene={scene} />
}
