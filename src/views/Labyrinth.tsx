// A single walk from the south gate to the crest. Each third of the dial
// reverses the order of its seven lanes. The turns have the same radius.
function walk() {
  const point = (r: number, a: number) => [r * Math.cos(a), r * Math.sin(a)].join(' ')
  const gate = Math.PI / 2,
    sector = (2 * Math.PI) / 3
  let d = 'M0 199'
  for (let panel = 0; panel < 3; panel++) {
    const start = gate + panel * sector,
      end = start + sector
    for (let i = 0; i < 7; i++) {
      const lane = panel % 2 ? 6 - i : i
      const r = 190 - 10 * lane
      const forward = i % 2 === 0
      const a = forward ? start + 7 / r : end - 7 / r
      const b = forward ? end - 7 / r : start + 7 / r
      if (i === 0) d += panel === 0 ? ' Q0 190 ' + point(r, a) : ' A' + r + ' ' + r + ' 0 0 1 ' + point(r, a)
      else d += ' A5 5 0 0 ' + Number(forward === Boolean(panel % 2)) + ' ' + point(r, a)
      d += ' A' + r + ' ' + r + ' 0 0 ' + Number(forward) + ' ' + point(r, b)
    }
  }
  return d + ' Q0 130 0 121'
}
const route = walk()
export function Labyrinth() {
  return (
    <svg aria-hidden="true" class="home-maze" viewBox="-202 -202 404 404" fill="none" stroke="currentColor">
      <path d={route} stroke-width="1.35" stroke-linecap="round" />
      <path d="M0 110l3 6 -3 6 -3 -6Z" fill="currentColor" />
    </svg>
  )
}
