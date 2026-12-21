/**
 * Where a till PIN is typed. 21 Dec (owner: "when i enter the till pin it suggests passwords from google").
 *
 * NOT type="password". A browser offers its saved passwords in every password box, and offers to save what was
 * typed, whatever autoComplete says -- so the owner's saved passwords opened under a cashier's PIN, and a manager's
 * PIN could be kept on the counter's computer. This is a plain number box whose digits are drawn as dots
 * (-webkit-text-security: Chrome, Edge, Safari, Firefox 111 on). A browser that cannot draw the dots keeps the
 * password box: digits are never shown. Copying is off, as it is in a password box.
 */
const DOTS = typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-security', 'disc')
const stop = (e) => e.preventDefault()

export default function PinBox({ style, ...rest }) {
  return (
    <input type={DOTS ? 'text' : 'password'} inputMode="numeric" autoComplete="off" autoCorrect="off" spellCheck={false}
      onCopy={stop} onCut={stop} onDragStart={stop} {...rest}
      style={DOTS ? { ...style, WebkitTextSecurity: 'disc' } : style} />
  )
}
