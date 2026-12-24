import { useEffect, useRef, useState } from 'react'
import type { Graphic, Section } from './graphics'
import { caption, type Filter, lookName } from './looks'
import { Picture, reduced } from './Picture'
import type { View } from './stage'

interface Open {
  graphic: Graphic
  view: View
}

function Viewer({ open, onPick, onClose }: { open: Open; onPick: (view: View) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { graphic, view } = open
  const [held, setHeld] = useState(() => (reduced() ? (view.pose ?? 0) : undefined))
  useEffect(() => dialog.current?.showModal(), [])
  const step = (by: number) => {
    const from = held ?? view.pose ?? 0
    setHeld(view.loop ? (from + by + view.loop) % view.loop : Math.max(0, from + by))
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes a dialog
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      aria-labelledby="viewer-name"
    >
      <div className="viewer">
        <header>
          <div>
            <h2 id="viewer-name">{graphic.name}</h2>
            {graphic.note && <p>{graphic.note}</p>}
          </div>
          <button type="button" id="viewer-close" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        <div
          className={`big ${graphic.shape ?? ''}`}
          style={{ '--shape': view.width / view.height } as React.CSSProperties}
        >
          <Picture view={view} tick={held} play label={`${graphic.name}, ${caption(view)}`} />
        </div>
        <footer>
          <div className="choices">
            {graphic.views.map((v) => (
              <button
                key={caption(v)}
                type="button"
                aria-pressed={v === view}
                onClick={() => {
                  if (!reduced()) setHeld(undefined)
                  onPick(v)
                }}
              >
                {caption(v)}
              </button>
            ))}
          </div>
          {!view.still && (
            <div className="steps">
              <button type="button" onClick={() => setHeld(held === undefined ? (view.pose ?? 0) : undefined)}>
                {held === undefined ? 'Pause' : 'Play'}
              </button>
              <button type="button" onClick={() => step(-1)}>
                Back one frame
              </button>
              <button type="button" onClick={() => step(1)}>
                Forward one frame
              </button>
              {held !== undefined && (
                <span>
                  Frame {held + 1}
                  {view.loop ? ` of ${view.loop}` : ''}
                </span>
              )}
            </div>
          )}
        </footer>
      </div>
    </dialog>
  )
}

function GraphicRow({ graphic, filter, onOpen }: { graphic: Graphic; filter: Filter; onOpen: (open: Open) => void }) {
  const views = graphic.views.filter((v) => filter === 'all' || v.look === filter)
  return (
    <article className={`row ${graphic.shape ?? 'tiles'}`} data-graphic={graphic.id} data-place={graphic.id}>
      <div className="name">
        <h3>{graphic.name}</h3>
        {graphic.note && <p>{graphic.note}</p>}
      </div>
      <div className="views" data-count={views.length} data-labels={views.some((v) => v.label)}>
        {views.map((view) => (
          <button
            key={caption(view)}
            type="button"
            className={`tile ${view.look}`}
            onClick={() => onOpen({ graphic, view })}
          >
            <Picture view={view} label={`${graphic.name}, ${caption(view)}`} />
            <span className="tag">
              <span>{lookName(view.look)}</span>
              {view.label && <small>{view.label}</small>}
            </span>
          </button>
        ))}
      </div>
    </article>
  )
}

export function Graphics({ sections, filter }: { sections: Section[]; filter: Filter }) {
  const [open, setOpen] = useState<Open>()
  return (
    <>
      {sections.map((section) => (
        <section key={section.id} id={section.id}>
          <h2>{section.title}</h2>
          <div className="rows">
            {section.list.map((graphic) => (
              <GraphicRow key={graphic.id} graphic={graphic} filter={filter} onOpen={setOpen} />
            ))}
          </div>
        </section>
      ))}
      {open && (
        <Viewer
          key={open.graphic.id}
          open={open}
          onPick={(view) => setOpen({ ...open, view })}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  )
}
