import {
  type Bounds,
  boundsAreaOverlap,
  boundsDistance,
  getBoundFromCenteredRect,
  getBoundsFromPoints,
  getUnitVectorFromDirection,
  type Point,
} from "@tscircuit/math-utils"
import type {
  Chip,
  ChipId,
  InputProblem,
  PinId,
} from "../../types/InputProblem"
import type { Placement } from "../../types/OutputLayout"
import type { Side } from "../../types/Side"
import { getRotatedSize, rotatePinOffset } from "../../utils/rotatePinOffset"
import type {
  ParallelSeriesBranchGroup,
  SeriesBranchComponent,
} from "./findParallelSeriesBranchGroups"

/** Default rotations for movable two-pin components without an explicit lock. */
const DEFAULT_ROTATIONS: NonNullable<Chip["availableRotations"]> = [
  0, 90, 180, 270,
]
const CLEARANCE_EPSILON = 1e-6

const OUTWARD_BY_SIDE: Record<Side, Point> = {
  "x+": { x: 1, y: 0 },
  "x-": { x: -1, y: 0 },
  "y+": { x: 0, y: 1 },
  "y-": { x: 0, y: -1 },
}

type LayoutAxes = {
  outward: Point
  tangent: Point
}

type BranchLayout = {
  placements: Record<ChipId, Placement>
  terminalOutwardCoordinate: number
}

const dot = (point: Point, axis: Point): number =>
  point.x * axis.x + point.y * axis.y

const pointFromCoordinates = ({
  outwardCoordinate,
  tangentCoordinate,
  axes,
}: {
  outwardCoordinate: number
  tangentCoordinate: number
  axes: LayoutAxes
}): Point => ({
  x: axes.outward.x * outwardCoordinate + axes.tangent.x * tangentCoordinate,
  y: axes.outward.y * outwardCoordinate + axes.tangent.y * tangentCoordinate,
})

const getLayoutAxes = ({ pinOffset }: { pinOffset: Point }): LayoutAxes => {
  if (Math.abs(pinOffset.x) >= Math.abs(pinOffset.y)) {
    return {
      outward: getUnitVectorFromDirection(pinOffset.x >= 0 ? "right" : "left"),
      tangent: getUnitVectorFromDirection("up"),
    }
  }
  return {
    outward: getUnitVectorFromDirection(pinOffset.y >= 0 ? "up" : "down"),
    tangent: getUnitVectorFromDirection("right"),
  }
}

const getHalfExtent = ({ size, axis }: { size: Point; axis: Point }): number =>
  (Math.abs(axis.x) * size.x + Math.abs(axis.y) * size.y) / 2

/**
 * Choose an allowed rotation that makes the component's signal direction
 * (near pin -> far pin) point away from the main chip.
 */
const getOutwardRotation = ({
  chip,
  nearPinId,
  farPinId,
  inputProblem,
  outward,
  originalRotation,
}: {
  chip: Chip
  nearPinId: PinId
  farPinId: PinId
  inputProblem: InputProblem
  outward: Point
  originalRotation: number
}): number => {
  const nearPin = inputProblem.chipPinMap[nearPinId]
  const farPin = inputProblem.chipPinMap[farPinId]
  if (!nearPin || !farPin) return originalRotation

  const rotations = chip.availableRotations ?? DEFAULT_ROTATIONS
  let bestRotation = rotations[0] ?? 0
  let bestScore = Number.NEGATIVE_INFINITY
  for (const rotation of rotations) {
    const nearOffset = rotatePinOffset(nearPin.offset, rotation)
    const farOffset = rotatePinOffset(farPin.offset, rotation)
    const score = dot(
      {
        x: farOffset.x - nearOffset.x,
        y: farOffset.y - nearOffset.y,
      },
      outward,
    )
    if (
      score > bestScore ||
      (score === bestScore && rotation === originalRotation)
    ) {
      bestScore = score
      bestRotation = rotation
    }
  }
  return bestRotation
}

const getBounds = ({
  chip,
  placement,
}: {
  chip: Chip
  placement: Placement
}): Bounds => {
  const size = getRotatedSize(chip.size, placement.ccwRotationDegrees)
  return getBoundFromCenteredRect({
    center: placement,
    width: size.x,
    height: size.y,
  })
}

const layoutBranch = ({
  branch,
  mainPinId,
  mainChip,
  mainPlacement,
  inputProblem,
  axes,
  originalPlacements,
  extraGap,
}: {
  branch: SeriesBranchComponent[]
  mainPinId: PinId
  mainChip: Chip
  mainPlacement: Placement
  inputProblem: InputProblem
  axes: LayoutAxes
  originalPlacements: Record<ChipId, Placement>
  extraGap: number
}): BranchLayout | null => {
  const mainPin = inputProblem.chipPinMap[mainPinId]
  if (!mainPin) return null

  const mainSize = getRotatedSize(
    mainChip.size,
    mainPlacement.ccwRotationDegrees,
  )
  const mainPinOffset = rotatePinOffset(
    mainPin.offset,
    mainPlacement.ccwRotationDegrees,
  )
  const mainPinPosition = {
    x: mainPlacement.x + mainPinOffset.x,
    y: mainPlacement.y + mainPinOffset.y,
  }
  let previousOuterBodyCoordinate =
    dot(mainPlacement, axes.outward) +
    getHalfExtent({ size: mainSize, axis: axes.outward })
  previousOuterBodyCoordinate = Math.max(
    previousOuterBodyCoordinate,
    dot(mainPinPosition, axes.outward),
  )
  let previousFarPinTangentCoordinate = dot(mainPinPosition, axes.tangent)

  const placements: Record<ChipId, Placement> = {}
  let terminalOutwardCoordinate = previousOuterBodyCoordinate
  for (const branchComponent of branch) {
    const chip = inputProblem.chipMap[branchComponent.chipId]
    const originalPlacement = originalPlacements[branchComponent.chipId]
    const nearPin = inputProblem.chipPinMap[branchComponent.nearPinId]
    const farPin = inputProblem.chipPinMap[branchComponent.farPinId]
    if (!chip || !originalPlacement || !nearPin || !farPin) return null

    const rotation = getOutwardRotation({
      chip,
      nearPinId: branchComponent.nearPinId,
      farPinId: branchComponent.farPinId,
      inputProblem,
      outward: axes.outward,
      originalRotation: originalPlacement.ccwRotationDegrees,
    })
    const size = getRotatedSize(chip.size, rotation)
    const halfOutwardExtent = getHalfExtent({
      size,
      axis: axes.outward,
    })
    const nearPinOffset = rotatePinOffset(nearPin.offset, rotation)
    const farPinOffset = rotatePinOffset(farPin.offset, rotation)
    const outwardCoordinate =
      previousOuterBodyCoordinate +
      inputProblem.chipGap +
      extraGap +
      halfOutwardExtent
    const tangentCoordinate =
      previousFarPinTangentCoordinate - dot(nearPinOffset, axes.tangent)
    const center = pointFromCoordinates({
      outwardCoordinate,
      tangentCoordinate,
      axes,
    })
    placements[chip.chipId] = {
      ...center,
      ccwRotationDegrees: rotation,
    }

    previousOuterBodyCoordinate = outwardCoordinate + halfOutwardExtent
    previousFarPinTangentCoordinate =
      tangentCoordinate + dot(farPinOffset, axes.tangent)
    terminalOutwardCoordinate =
      outwardCoordinate + dot(farPinOffset, axes.outward)
  }

  return { placements, terminalOutwardCoordinate }
}

const translateBranchAlongTangent = ({
  branchLayout,
  shift,
  tangent,
}: {
  branchLayout: BranchLayout
  shift: number
  tangent: Point
}): void => {
  for (const placement of Object.values(branchLayout.placements)) {
    placement.x += tangent.x * shift
    placement.y += tangent.y * shift
  }
}

const getBranchTangentBounds = ({
  branchLayout,
  inputProblem,
  tangent,
}: {
  branchLayout: BranchLayout
  inputProblem: InputProblem
  tangent: Point
}): { min: number; max: number } => {
  const bounds = getBoundsFromPoints(
    Object.entries(branchLayout.placements).flatMap(([chipId, placement]) => {
      const chipBounds = getBounds({
        chip: inputProblem.chipMap[chipId]!,
        placement,
      })
      return [
        { x: chipBounds.minX, y: chipBounds.minY },
        { x: chipBounds.maxX, y: chipBounds.maxY },
      ]
    }),
  )
  if (!bounds) return { min: 0, max: 0 }
  if (Math.abs(tangent.x) >= Math.abs(tangent.y)) {
    return { min: bounds.minX, max: bounds.maxX }
  }
  return { min: bounds.minY, max: bounds.maxY }
}

const candidateHasClearance = ({
  candidatePlacements,
  originalPlacements,
  inputProblem,
}: {
  candidatePlacements: Record<ChipId, Placement>
  originalPlacements: Record<ChipId, Placement>
  inputProblem: InputProblem
}): boolean => {
  const candidateChipIds = new Set(Object.keys(candidatePlacements))
  const candidateEntries = Object.entries(candidatePlacements)
  // At zero requested gap the distance alone cannot distinguish contact
  // from an overlap with the jumper or a neighbouring component.
  const tooClose = (a: Bounds, b: Bounds) =>
    inputProblem.chipGap > CLEARANCE_EPSILON
      ? boundsDistance(a, b) < inputProblem.chipGap - CLEARANCE_EPSILON
      : boundsAreaOverlap(a, b) > CLEARANCE_EPSILON

  for (let index = 0; index < candidateEntries.length; index++) {
    const [chipId, placement] = candidateEntries[index]!
    const chip = inputProblem.chipMap[chipId]
    if (!chip) return false
    const bounds = getBounds({ chip, placement })

    for (
      let otherIndex = index + 1;
      otherIndex < candidateEntries.length;
      otherIndex++
    ) {
      const [otherChipId, otherPlacement] = candidateEntries[otherIndex]!
      const otherChip = inputProblem.chipMap[otherChipId]
      if (
        !otherChip ||
        tooClose(
          bounds,
          getBounds({ chip: otherChip, placement: otherPlacement }),
        )
      ) {
        return false
      }
    }

    for (const [otherChipId, otherPlacement] of Object.entries(
      originalPlacements,
    )) {
      if (candidateChipIds.has(otherChipId)) continue
      const otherChip = inputProblem.chipMap[otherChipId]
      if (
        !otherChip ||
        tooClose(
          bounds,
          getBounds({ chip: otherChip, placement: otherPlacement }),
        )
      ) {
        return false
      }
    }
  }

  return true
}

/**
 * Match the jumper's two ends to the order of the branches, without
 * swapping connections. Reject the reflow if any locked orientation prevents
 * parallel lanes, or the four point-to-point links would not get shorter.
 */
const placeBridge = ({
  group,
  axes,
  candidate,
  original,
  inputProblem,
}: {
  group: ParallelSeriesBranchGroup
  axes: LayoutAxes
  candidate: Record<ChipId, Placement>
  original: Record<ChipId, Placement>
  inputProblem: InputProblem
}): Placement | null => {
  const bridge = group.bridge!
  const chip = inputProblem.chipMap[bridge.chipId]!
  const main = original[group.mainChipId]!
  if (!original[bridge.chipId]) return null

  const pinPoint = (pinId: PinId, placement: Placement) => {
    const offset = rotatePinOffset(
      inputProblem.chipPinMap[pinId]!.offset,
      placement.ccwRotationDegrees,
    )
    return { x: placement.x + offset.x, y: placement.y + offset.y }
  }
  const distance = (a: Point, b: Point) =>
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
  const getLane = (i: 0 | 1) => {
    const part = group.branches[i][0]!
    const placement = candidate[part.chipId]!
    const size = getRotatedSize(
      inputProblem.chipMap[part.chipId]!.size,
      placement.ccwRotationDegrees,
    )
    return {
      part,
      anchor: pinPoint(group.mainPinIds[i], main),
      near: pinPoint(part.nearPinId, placement),
      far: pinPoint(part.farPinId, placement),
      edge:
        dot(placement, axes.outward) +
        getHalfExtent({ size, axis: axes.outward }),
      end: bridge.pinIds[i],
    }
  }
  const first = getLane(0)
  const second = getLane(1)
  const lanes = [first, second]
  const along = (p: Point) => dot(p, axes.outward)
  const across = (p: Point) => dot(p, axes.tangent)
  if (
    lanes.some(
      ({ near, far }) =>
        along(far) <= along(near) ||
        Math.abs(across(far) - across(near)) > CLEARANCE_EPSILON,
    )
  ) {
    return null
  }

  const linkLength = (
    placements: Record<ChipId, Placement>,
    jumper: Placement,
  ) =>
    lanes.reduce((total, { part, anchor, end }) => {
      const placement = placements[part.chipId]!
      return (
        total +
        distance(anchor, pinPoint(part.nearPinId, placement)) +
        distance(pinPoint(part.farPinId, placement), pinPoint(end, jumper))
      )
    }, 0)
  const before = linkLength(original, original[bridge.chipId]!)
  const pitch = across(second.far) - across(first.far)
  if (pitch * (across(second.anchor) - across(first.anchor)) <= 0) return null
  const outside = Math.max(
    first.edge,
    second.edge,
    along(first.far),
    along(second.far),
  )
  for (const rotation of chip.availableRotations ?? DEFAULT_ROTATIONS) {
    const a = rotatePinOffset(
      inputProblem.chipPinMap[first.end]!.offset,
      rotation,
    )
    const b = rotatePinOffset(
      inputProblem.chipPinMap[second.end]!.offset,
      rotation,
    )
    if (
      Math.abs(along(a) - along(b)) > CLEARANCE_EPSILON ||
      pitch * (across(b) - across(a)) <= 0
    ) {
      continue
    }
    const size = getRotatedSize(chip.size, rotation)
    const center = pointFromCoordinates({
      axes,
      outwardCoordinate:
        outside +
        inputProblem.chipGap +
        getHalfExtent({ size, axis: axes.outward }),
      tangentCoordinate:
        (across(first.far) + across(second.far) - across(a) - across(b)) / 2,
    })
    const placement = { ...center, ccwRotationDegrees: rotation }
    if (linkLength(candidate, placement) < before - CLEARANCE_EPSILON) {
      return placement
    }
  }
  return null
}

/**
 * Reflow a topology-detected U-shaped path into two parallel columns. Returns
 * null when the candidate cannot preserve the requested component clearance.
 */
export const layoutParallelSeriesBranchGroup = ({
  group,
  chipPlacements,
  inputProblem,
}: {
  group: ParallelSeriesBranchGroup
  chipPlacements: Record<ChipId, Placement>
  inputProblem: InputProblem
}): Record<ChipId, Placement> | null => {
  const mainChip = inputProblem.chipMap[group.mainChipId]
  const mainPlacement = chipPlacements[group.mainChipId]
  const firstMainPin = inputProblem.chipPinMap[group.mainPinIds[0]]
  if (!mainChip || !mainPlacement || !firstMainPin) return null

  // A corner pin on a tall chip can extend farther along the edge than
  // across it. The jumper lanes must follow the declared pin side.
  const rotatedDirection = rotatePinOffset(
    group.bridge ? OUTWARD_BY_SIDE[firstMainPin.side] : firstMainPin.offset,
    mainPlacement.ccwRotationDegrees,
  )
  const axes = getLayoutAxes({ pinOffset: rotatedDirection })
  const branchEntries = group.branches
    .map((branch, index) => ({
      branch,
      mainPinId: group.mainPinIds[index]!,
    }))
    .sort((first, second) => {
      const getMainPinTangentCoordinate = (pinId: PinId) => {
        const pin = inputProblem.chipPinMap[pinId]!
        const offset = rotatePinOffset(
          pin.offset,
          mainPlacement.ccwRotationDegrees,
        )
        return dot(
          {
            x: mainPlacement.x + offset.x,
            y: mainPlacement.y + offset.y,
          },
          axes.tangent,
        )
      }
      return (
        getMainPinTangentCoordinate(first.mainPinId) -
        getMainPinTangentCoordinate(second.mainPinId)
      )
    })

  let branchLayouts = branchEntries.map(({ branch, mainPinId }) =>
    layoutBranch({
      branch,
      mainPinId,
      mainChip,
      mainPlacement,
      inputProblem,
      axes,
      originalPlacements: chipPlacements,
      extraGap: 0,
    }),
  )
  if (branchLayouts.some((layout) => !layout)) return null

  // Keep the shared outer connection perpendicular to the columns. A shorter
  // branch receives evenly distributed extra spacing instead of moving away
  // from its main-chip anchor as one rigid block.
  const terminalOutwardCoordinate = Math.max(
    ...branchLayouts.map((layout) => layout!.terminalOutwardCoordinate),
  )
  branchLayouts = branchEntries.map(({ branch, mainPinId }, index) => {
    const branchLayout = branchLayouts[index]!
    const extraGap =
      (terminalOutwardCoordinate - branchLayout.terminalOutwardCoordinate) /
      branch.length
    return layoutBranch({
      branch,
      mainPinId,
      mainChip,
      mainPlacement,
      inputProblem,
      axes,
      originalPlacements: chipPlacements,
      extraGap,
    })
  })
  if (branchLayouts.some((layout) => !layout)) return null

  // Separate the columns symmetrically when their main-chip pins are closer
  // together than the component bodies permit.
  const firstBounds = getBranchTangentBounds({
    branchLayout: branchLayouts[0]!,
    inputProblem,
    tangent: axes.tangent,
  })
  const secondBounds = getBranchTangentBounds({
    branchLayout: branchLayouts[1]!,
    inputProblem,
    tangent: axes.tangent,
  })
  const separationDeficit = Math.max(
    0,
    firstBounds.max + inputProblem.chipGap - secondBounds.min,
  )
  translateBranchAlongTangent({
    branchLayout: branchLayouts[0]!,
    shift: -separationDeficit / 2,
    tangent: axes.tangent,
  })
  translateBranchAlongTangent({
    branchLayout: branchLayouts[1]!,
    shift: separationDeficit / 2,
    tangent: axes.tangent,
  })

  const candidatePlacements = Object.assign(
    {},
    branchLayouts[0]!.placements,
    branchLayouts[1]!.placements,
  )
  if (group.bridge) {
    const placement = placeBridge({
      group,
      axes,
      candidate: candidatePlacements,
      original: chipPlacements,
      inputProblem,
    })
    if (!placement) return null
    candidatePlacements[group.bridge.chipId] = placement
  }
  if (
    !candidateHasClearance({
      candidatePlacements,
      originalPlacements: chipPlacements,
      inputProblem,
    })
  ) {
    return null
  }
  return candidatePlacements
}
