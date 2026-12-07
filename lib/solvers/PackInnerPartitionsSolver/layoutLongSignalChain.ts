import type { Chip, ChipPin, InputProblem } from "../../types/InputProblem"
import type { OutputLayout } from "../../types/OutputLayout"
import { createPinOwnerMap } from "../../utils/createPinOwnerMap"
import { getRotatedSize, rotatePinOffset } from "../../utils/rotatePinOffset"

type Link = { neighbor: Chip; pin: ChipPin }
const pinDirection = {
  "x-": { x: -1, y: 0 },
  "x+": { x: 1, y: 0 },
  "y-": { x: 0, y: -1 },
  "y+": { x: 0, y: 1 },
}

// For long point-to-point buses use signal order rather than footprint size.
// Leave short sequences to the generic packer (which also optimizes weak nets).
export function layoutLongSignalChain(
  problem: InputProblem,
): OutputLayout | null {
  const chips = Object.values(problem.chipMap)
  if (chips.length < 16 || chips.some((chip) => chip.fixedPosition)) return null
  const owners = createPinOwnerMap(problem)
  const links = new Map(chips.map((chip) => [chip, [] as Link[]]))
  for (const [key, connected] of Object.entries(problem.pinStrongConnMap)) {
    if (!connected) continue
    const [a, b] = key.split("-")
    if (!a || !b) return null
    // A strong connection is stored in both directions.
    if (a > b && problem.pinStrongConnMap[`${b}-${a}`]) continue
    const from = owners.get(a),
      to = owners.get(b)
    if (!from || !to || from === to) return null
    links.get(from)!.push({ neighbor: to, pin: problem.chipPinMap[a]! })
    links.get(to)!.push({ neighbor: from, pin: problem.chipPinMap[b]! })
  }
  const ends = chips.filter((chip) => links.get(chip)!.length === 1)
  if (
    ends.length !== 2 ||
    chips.some((chip) => links.get(chip)!.length !== 2 && !ends.includes(chip))
  )
    return null

  // Only use the straight-through layout if every link can face its neighbor
  // at a permitted rotation. Trying both ends handles rotation-locked chips.
  for (const start of ends) {
    const layout: OutputLayout = { chipPlacements: {}, groupPlacements: {} }
    let previous: Chip | undefined
    let chip: Chip | undefined = start
    let leftEdge = 0
    let signalY = 0
    while (chip) {
      const connections: Link[] = links.get(chip)!
      const incoming = connections.find((link) => link.neighbor === previous)
      const outgoing: Link | undefined = connections.find(
        (link) => link.neighbor !== previous,
      )
      const angle = (chip.availableRotations ?? [0, 90, 180, 270]).find(
        (rotation) =>
          (!incoming ||
            rotatePinOffset(pinDirection[incoming.pin.side], rotation).x ===
              -1) &&
          (!outgoing ||
            rotatePinOffset(pinDirection[outgoing.pin.side], rotation).x === 1),
      )
      if (angle === undefined) break
      const size = getRotatedSize(chip.size, angle)
      const offsets = chip.pins.map((id) =>
        rotatePinOffset(problem.chipPinMap[id]!.offset, angle),
      )
      const left = Math.max(size.x / 2, ...offsets.map((p) => -p.x))
      const right = Math.max(size.x / 2, ...offsets.map((p) => p.x))
      const x = leftEdge + left
      const y =
        signalY - (incoming ? rotatePinOffset(incoming.pin.offset, angle).y : 0)
      layout.chipPlacements[chip.chipId] = { x, y, ccwRotationDegrees: angle }
      leftEdge = x + right + problem.chipGap
      if (outgoing) signalY = y + rotatePinOffset(outgoing.pin.offset, angle).y
      previous = chip
      chip = outgoing?.neighbor
    }
    // A disconnected cycle can have degree two at every vertex.
    if (Object.keys(layout.chipPlacements).length === chips.length)
      return layout
  }
  return null
}
