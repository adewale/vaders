import { useLayoutEffect, useRef } from 'react'

interface ForfeitDialogProps {
  onCancel: () => void
  onLeave: () => void
  onConfirm: () => void
}

export function ForfeitDialog({ onCancel, onLeave, onConfirm }: ForfeitDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    const element = dialog.current!
    if (element.showModal) element.showModal()
    else element.open = true
    cancel.current?.focus()

    // Keep window-level shortcuts out of the modal. Leave native Tab and
    // button activation intact, including Space on the focused button.
    const handleKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation()
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
      } else if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', handleKey, true)
    return () => {
      window.removeEventListener('keydown', handleKey, true)
      element.close?.()
    }
  }, [onCancel])

  return (
    <dialog
      ref={dialog}
      className="forfeit-dialog"
      data-testid="forfeit-dialog"
      aria-labelledby="forfeit-title"
      aria-describedby="forfeit-detail"
      onCancel={onCancel}
    >
      <h2 id="forfeit-title">End game for everyone?</h2>
      <p id="forfeit-detail">Your team will lose this match. Choose Leave to let them play on.</p>
      <div>
        <button type="button" data-testid="cancel-forfeit" ref={cancel} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" data-testid="leave-game" onClick={onLeave}>
          Leave
        </button>
        <button type="button" data-testid="confirm-forfeit" className="danger" onClick={onConfirm}>
          End game for everyone
        </button>
      </div>
    </dialog>
  )
}
