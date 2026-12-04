import { ReactNode, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type DialogEntry = { root: HTMLElement; panel: HTMLElement; initialFocusSelector?: string; close: () => void }
type BackgroundState = { inert: boolean; ariaHidden: string | null }

const dialogStack: DialogEntry[] = []
const background = new Map<HTMLElement, BackgroundState>()
let backgroundObserver: MutationObserver | null = null
let previousOverflow = ''

export function closeTopDialog() {
  const active = dialogStack[dialogStack.length - 1]
  if (!active) return false
  active.close()
  return true
}

function updateBackground() {
  const active = dialogStack[dialogStack.length - 1]
  if (!active) {
    backgroundObserver?.disconnect()
    backgroundObserver = null
    for (const [element, previous] of background) {
      element.inert = previous.inert
      if (previous.ariaHidden === null) element.removeAttribute('aria-hidden')
      else element.setAttribute('aria-hidden', previous.ariaHidden)
    }
    background.clear()
    document.body.style.overflow = previousOverflow
    return
  }
  for (const element of Array.from(document.body.children)) {
    if (!(element instanceof HTMLElement)) continue
    if (!background.has(element)) background.set(element, { inert: element.inert, ariaHidden: element.getAttribute('aria-hidden') })
    const isActive = element === active.root
    element.inert = !isActive
    if (isActive) element.removeAttribute('aria-hidden')
    else element.setAttribute('aria-hidden', 'true')
  }
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),[contenteditable="true"],summary'
function visible(element: HTMLElement) {
  return element.isConnected && !element.closest('[inert]') && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
}
function focusable(panel: HTMLElement) {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(element => element.tabIndex >= 0 && visible(element))
}
function focusInitial(entry: DialogEntry) {
  const requested = entry.initialFocusSelector ? entry.panel.querySelector<HTMLElement>(entry.initialFocusSelector) : null
  const target = requested && visible(requested) && !requested.matches(':disabled') ? requested : focusable(entry.panel)[0] || entry.panel
  target.focus({ preventScroll: true })
}

interface DialogProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  id?: string
  label?: string
  labelledBy?: string
  describedBy?: string
  className?: string
  overlayClassName?: string
  initialFocusSelector?: string
}

/** A modal with one active focus scope, including when dialogs are nested. */
export default function Dialog({ open, onClose, children, id, label, labelledBy, describedBy, className = '', overlayClassName = 'fixed inset-0 z-50 bg-black/40 grid place-items-center px-4', initialFocusSelector }: DialogProps) {
  const generatedId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const openerRef = useRef<{ element: HTMLElement | null } | null>(null)
  const [portalRoot] = useState(() => {
    const element = document.createElement('div')
    element.dataset.bftDialogRoot = ''
    return element
  })
  onCloseRef.current = onClose

  useLayoutEffect(() => {
    if (!open || !panelRef.current) return
    const panel = panelRef.current
    // Preserve the real trigger across React StrictMode's effect setup/cleanup replay.
    if (!openerRef.current) openerRef.current = { element: document.activeElement instanceof HTMLElement ? document.activeElement : null }
    const opener = openerRef.current.element
    const entry = { root: portalRoot, panel, initialFocusSelector, close: () => onCloseRef.current() }
    document.body.appendChild(portalRoot)
    if (!dialogStack.length) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      backgroundObserver = new MutationObserver(updateBackground)
      backgroundObserver.observe(document.body, { childList: true })
    }
    dialogStack.push(entry)
    updateBackground()
    const isTop = () => dialogStack[dialogStack.length - 1] === entry
    const focusFirst = () => focusInitial(entry)
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopImmediatePropagation()
        entry.close()
      } else if (event.key === 'Tab') {
        const targets = focusable(panel)
        const current = document.activeElement
        if (!targets.length) {
          event.preventDefault()
          panel.focus({ preventScroll: true })
        } else if (!targets.includes(current as HTMLElement) || (event.shiftKey && current === targets[0]) || (!event.shiftKey && current === targets[targets.length - 1])) {
          event.preventDefault()
          targets[event.shiftKey ? targets.length - 1 : 0].focus({ preventScroll: true })
        }
      }
    }
    const onFocus = (event: FocusEvent) => {
      if (isTop() && !panel.contains(event.target as Node)) focusFirst()
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('focusin', onFocus, true)
    focusFirst()
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('focusin', onFocus, true)
      const index = dialogStack.indexOf(entry)
      if (index !== -1) dialogStack.splice(index, 1)
      portalRoot.remove()
      updateBackground()
      // A microtask also avoids restoring focus outside a StrictMode remount.
      queueMicrotask(() => {
        if (dialogStack.some(dialog => dialog.root === portalRoot)) return
        openerRef.current = null
        const active = dialogStack[dialogStack.length - 1]
        if (opener && visible(opener) && !opener.matches(':disabled') && (!active || active.panel.contains(opener))) opener.focus({ preventScroll: true })
        else if (active && !active.panel.contains(document.activeElement)) focusInitial(active)
      })
    }
  }, [open, portalRoot, initialFocusSelector])

  if (!open) return null
  return createPortal(
    <div className={overlayClassName} onMouseDown={event => { if (event.target === event.currentTarget) onCloseRef.current() }}>
      <div ref={panelRef} id={id || `bft-dialog-${generatedId}`} role="dialog" aria-modal="true" aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} aria-describedby={describedBy} tabIndex={-1} className={className}>
        {children}
      </div>
    </div>,
    portalRoot,
  )
}
