// The customer chip's birthday wish (21 Dec, #55): from Inventory's wallet `occasions`, never a year.
import { occasionBadges } from '../src/lib/occasions.js'
let passed = 0, failed = 0
const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? passed++ : failed++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` -- got ${JSON.stringify(a)}`}`) }
eq('a birthday today', occasionBadges([{ kind: 'BIRTHDAY', day: '12-18', today: true, inDays: 0 }]), ['Birthday today'])
eq('an anniversary today', occasionBadges([{ kind: 'ANNIVERSARY', day: '12-18', today: true, inDays: 0 }]), ['Anniversary today'])
eq('a birthday in three days', occasionBadges([{ kind: 'BIRTHDAY', day: '12-24', today: false, inDays: 3 }]), ['Birthday in 3 days'])
eq('tomorrow is "1 day"', occasionBadges([{ kind: 'BIRTHDAY', day: '12-19', today: false, inDays: 1 }]), ['Birthday in 1 day'])
eq('a birthday months away says nothing', occasionBadges([{ kind: 'BIRTHDAY', day: '06-01', today: false, inDays: 160 }]), [])
eq('no field, or none saved: no badge', [occasionBadges(undefined), occasionBadges([]), occasionBadges(null)], [[], [], []])
eq('rubbish in the list is ignored', occasionBadges([null, { kind: 'X' }, { kind: 'BIRTHDAY', today: true }]), ['Birthday today'])
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
