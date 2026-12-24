interface SelectBoxProps {
  label: string
  checked: boolean
  /** Some, but not all, of what the row stands for is ticked. */
  isMixed?: boolean
  onToggle: () => void
}

export function SelectBox({ label, checked, isMixed = false, onToggle }: SelectBoxProps) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      ref={box => { if (box) box.indeterminate = isMixed }}
      onChange={onToggle}
      // The row and the X key reach it; a second tab stop per row would double the way through the list.
      tabIndex={-1}
      className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 cursor-pointer"
    />
  )
}
