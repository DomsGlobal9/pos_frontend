/**
 * The key that does what a button does, shown on the button (8 Dec, owner: "if shortcut keys are there, add them
 * on the buttons also"). Hidden from screen readers -- the button says it with aria-keyshortcuts -- so a button's
 * name stays its words ("Take payment", not "Take payment F2"), and hidden on a touch screen, where there is no
 * keyboard to press it on.
 */
export default function Kbd({ children, tone }) {
  return <kbd className={tone ? `kbd ${tone}` : 'kbd'} aria-hidden="true">{children}</kbd>
}
