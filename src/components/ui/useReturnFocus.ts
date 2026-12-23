import { useRef } from 'react'

/**
 * Radix gives the focus back only to a <Dialog.Trigger>. For a dialog that is opened from code:
 * call `remember` in onOpenAutoFocus, and pass `giveBack` as onCloseAutoFocus.
 */
export function useReturnFocus() {
  const opener = useRef<Element | null>(null)
  return {
    remember: () => { opener.current = document.activeElement },
    giveBack: (event: Event) => {
      event.preventDefault()
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus()
    },
  }
}
