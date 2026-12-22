import { useLayoutEffect, useRef } from 'react'
import { drawCelLogo } from '../renderer/celHudArt'
import { drawCelTitle } from '../renderer/celHudAnnouncement'
import { loadCelType } from '../typography'

/** The same hand-lettered mark and title flashes seen in the playfield.
 * Keep the name as ordinary text for screen readers and canvas fallback. */
export function CelHeading({ title }: { title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || typeof Path2D === 'undefined') return
    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (title) {
        ctx.save()
        ctx.translate(850, 116)
        drawCelTitle(ctx, title, 0)
        ctx.restore()
      } else drawCelLogo(ctx, 800, 120, 1550)
      canvas.dataset.painted = 'true'
    }
    draw()
    // The logo is drawn shapes. Titles are type, which may still be on its way.
    let current = true
    if (title) void loadCelType().then(() => current && draw())
    // Drawn once, so nothing else would bring it back after a graphics reset.
    canvas.addEventListener('contextrestored', draw)
    return () => {
      current = false
      canvas.removeEventListener('contextrestored', draw)
    }
  }, [title])

  return (
    <span className="cel-heading">
      <canvas ref={ref} width={title ? 1700 : 1600} height={240} />
      <span>{title ?? 'V A D E R S'}</span>
    </span>
  )
}
