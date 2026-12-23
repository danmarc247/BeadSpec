import { create } from 'zustand'

/** Whether the step by step setup is open. It is opened from several places. */
export const useTrackerSetup = create<{ open: boolean; setOpen: (open: boolean) => void }>(set => ({
  open: false,
  setOpen: open => set({ open }),
}))
