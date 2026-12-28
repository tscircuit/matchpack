import type { ChipId, InputProblem, PinId } from "../../types/InputProblem"
import { getPinIdToStronglyConnectedPinsObj } from "../LayoutPipelineSolver/getPinIdToStronglyConnectedPinsObj"

/** Every series element must have one entry pin and one exit pin. */
const TWO_PIN_COMPONENT_PIN_COUNT = 2

export type SeriesBranchComponent = {
  chipId: ChipId
  /** Pin facing the main chip. */
  nearPinId: PinId
  /** Pin facing the shared outer connection. */
  farPinId: PinId
}

export type ParallelSeriesBranchGroup = {
  mainChipId: ChipId
  mainPinIds: [PinId, PinId]
  branches: [SeriesBranchComponent[], SeriesBranchComponent[]]
  /** A three-pin jumper can join the two branches instead of a direct wire. */
  bridge?: { chipId: ChipId; pinIds: [PinId, PinId] }
}

type ChipConnection = {
  selfPinId: PinId
  otherPinId: PinId
  otherChipId: ChipId
}

const buildConnectionsByChip = (
  inputProblem: InputProblem,
): Map<ChipId, ChipConnection[]> => {
  const pinOwnerMap = new Map<PinId, ChipId>()
  for (const chip of Object.values(inputProblem.chipMap)) {
    for (const pinId of chip.pins) pinOwnerMap.set(pinId, chip.chipId)
  }

  const connectedPinsByPinId = getPinIdToStronglyConnectedPinsObj(inputProblem)
  const connectionsByChip = new Map<ChipId, ChipConnection[]>()
  for (const [pinId, connectedPins] of Object.entries(connectedPinsByPinId)) {
    const chipId = pinOwnerMap.get(pinId)
    if (!chipId) continue
    for (const connectedPin of connectedPins) {
      const otherChipId = pinOwnerMap.get(connectedPin.pinId)
      if (!otherChipId || otherChipId === chipId) continue
      const connections = connectionsByChip.get(chipId) ?? []
      connections.push({
        selfPinId: pinId,
        otherPinId: connectedPin.pinId,
        otherChipId,
      })
      connectionsByChip.set(chipId, connections)
    }
  }
  return connectionsByChip
}

const findTwoPinComponentPath = ({
  inputProblem,
  connectionsByChip,
  mainChipId,
  startChipId,
  endChipId,
}: {
  inputProblem: InputProblem
  connectionsByChip: Map<ChipId, ChipConnection[]>
  mainChipId: ChipId
  startChipId: ChipId
  endChipId: ChipId
}): ChipId[] | null => {
  if (startChipId === endChipId) return null

  const canUseChip = (chipId: ChipId): boolean => {
    const chip = inputProblem.chipMap[chipId]
    return (
      chipId !== mainChipId &&
      chip?.pins.length === TWO_PIN_COMPONENT_PIN_COUNT &&
      !chip.fixedPosition
    )
  }
  if (!canUseChip(startChipId) || !canUseChip(endChipId)) return null

  const queue: ChipId[][] = [[startChipId]]
  const visited = new Set<ChipId>([startChipId])
  while (queue.length > 0) {
    const path = queue.shift()!
    const chipId = path[path.length - 1]!
    if (chipId === endChipId) return path

    for (const connection of connectionsByChip.get(chipId) ?? []) {
      const nextChipId = connection.otherChipId
      if (!canUseChip(nextChipId) || visited.has(nextChipId)) continue
      visited.add(nextChipId)
      queue.push([...path, nextChipId])
    }
  }
  return null
}

/**
 * Validate that `pathChipIds` is a pure series path. Every component must use
 * its two different pins and have exactly the two expected neighbours. This
 * keeps branched or multiply-connected circuits out of the reflow stage.
 */
const getOrderedSeriesComponents = ({
  inputProblem,
  connectionsByChip,
  mainChipId,
  mainPinIds,
  pathChipIds,
}: {
  inputProblem: InputProblem
  connectionsByChip: Map<ChipId, ChipConnection[]>
  mainChipId: ChipId
  mainPinIds: [PinId, PinId]
  pathChipIds: ChipId[]
}): SeriesBranchComponent[] | null => {
  const ordered: SeriesBranchComponent[] = []

  for (let index = 0; index < pathChipIds.length; index++) {
    const chipId = pathChipIds[index]!
    const chip = inputProblem.chipMap[chipId]
    const connections = connectionsByChip.get(chipId) ?? []
    if (
      !chip ||
      connections.length !== TWO_PIN_COMPONENT_PIN_COUNT ||
      new Set(connections.map((connection) => connection.selfPinId)).size !==
        TWO_PIN_COMPONENT_PIN_COUNT
    ) {
      return null
    }

    const previousChipId = index === 0 ? mainChipId : pathChipIds[index - 1]!
    const nextChipId =
      index === pathChipIds.length - 1 ? mainChipId : pathChipIds[index + 1]!
    const previousConnection = connections.find(
      (connection) => connection.otherChipId === previousChipId,
    )
    const nextConnection = connections.find(
      (connection) => connection.otherChipId === nextChipId,
    )
    if (
      !previousConnection ||
      !nextConnection ||
      previousConnection.selfPinId === nextConnection.selfPinId
    ) {
      return null
    }
    if (index === 0 && previousConnection.otherPinId !== mainPinIds[0]) {
      return null
    }
    if (
      index === pathChipIds.length - 1 &&
      nextConnection.otherPinId !== mainPinIds[1]
    ) {
      return null
    }

    ordered.push({
      chipId,
      nearPinId: previousConnection.selfPinId,
      farPinId: nextConnection.selfPinId,
    })
  }

  return ordered
}

/**
 * Walk inward from a three-pin jumper with two connected ends. Its third
 * pin may be on a net, but no other point-to-point wires may move with it.
 */
const findBridgedPair = (
  bridgeId: ChipId,
  inputProblem: InputProblem,
  connectionsByChip: Map<ChipId, ChipConnection[]>,
): ParallelSeriesBranchGroup | null => {
  const ends = connectionsByChip.get(bridgeId)
  if (!ends || ends.length !== 2) return null
  const [a, b] = ends
  if (!a || !b || a.otherChipId === b.otherChipId) return null
  const sideA = inputProblem.chipPinMap[a.selfPinId]!.side
  const sideB = inputProblem.chipPinMap[b.selfPinId]!.side
  if (sideA === sideB || sideA[0] !== sideB[0]) return null

  const getBranch = (end: ChipConnection) => {
    const chip = inputProblem.chipMap[end.otherChipId]
    const edges = connectionsByChip.get(end.otherChipId)
    if (
      !chip ||
      chip.fixedPosition ||
      chip.pins.length !== 2 ||
      edges?.length !== 2
    ) {
      return null
    }
    const near = edges.find((edge) => edge.otherChipId !== bridgeId)
    if (!near || near.selfPinId === end.otherPinId) return null
    return {
      mainChipId: near.otherChipId,
      mainPinId: near.otherPinId,
      component: {
        chipId: chip.chipId,
        nearPinId: near.selfPinId,
        farPinId: end.otherPinId,
      },
    }
  }

  const first = getBranch(a)
  const second = getBranch(b)
  if (!first || !second || first.mainChipId !== second.mainChipId) return null
  const mainChipId = first.mainChipId
  const mainPinIds: [PinId, PinId] = [first.mainPinId, second.mainPinId]
  if (
    inputProblem.chipMap[mainChipId]!.pins.length <= 2 ||
    first.mainPinId === second.mainPinId ||
    inputProblem.chipPinMap[first.mainPinId]!.side !==
      inputProblem.chipPinMap[second.mainPinId]!.side ||
    connectionsByChip
      .get(mainChipId)!
      .filter((edge) => mainPinIds.includes(edge.selfPinId)).length !== 2
  ) {
    return null
  }
  return {
    mainChipId,
    mainPinIds,
    branches: [[first.component], [second.component]],
    bridge: { chipId: bridgeId, pinIds: [a.selfPinId, b.selfPinId] },
  }
}

/**
 * Finds topology shaped like a U:
 *
 * main pin A -> two-pin components -> shared outer connection
 * main pin B -> two-pin components -> shared outer connection
 *
 * An even-length series path is split in half. For two pull-ups terminating
 * on a three-pin jumper, the jumper itself separates the two branches.
 */
export const findParallelSeriesBranchGroups = (
  inputProblem: InputProblem,
): ParallelSeriesBranchGroup[] => {
  const connectionsByChip = buildConnectionsByChip(inputProblem)
  const groups: ParallelSeriesBranchGroup[] = []
  const usedPathChipIds = new Set<ChipId>()

  for (const mainChip of Object.values(inputProblem.chipMap)) {
    // The anchor must not itself be one of the two-pin series elements.
    if (mainChip.pins.length <= TWO_PIN_COMPONENT_PIN_COUNT) continue

    if (mainChip.pins.length === 3 && !mainChip.fixedPosition) {
      const pair = findBridgedPair(
        mainChip.chipId,
        inputProblem,
        connectionsByChip,
      )
      if (pair) {
        groups.push(pair)
        continue
      }
    }

    const mainConnections = connectionsByChip.get(mainChip.chipId) ?? []
    for (
      let firstIndex = 0;
      firstIndex < mainConnections.length;
      firstIndex++
    ) {
      const firstConnection = mainConnections[firstIndex]!
      const firstPin = inputProblem.chipPinMap[firstConnection.selfPinId]
      if (!firstPin) continue

      for (
        let secondIndex = firstIndex + 1;
        secondIndex < mainConnections.length;
        secondIndex++
      ) {
        const secondConnection = mainConnections[secondIndex]!
        const secondPin = inputProblem.chipPinMap[secondConnection.selfPinId]
        if (
          !secondPin ||
          firstPin.side !== secondPin.side ||
          firstConnection.selfPinId === secondConnection.selfPinId
        ) {
          continue
        }

        const pathChipIds = findTwoPinComponentPath({
          inputProblem,
          connectionsByChip,
          mainChipId: mainChip.chipId,
          startChipId: firstConnection.otherChipId,
          endChipId: secondConnection.otherChipId,
        })
        if (
          !pathChipIds ||
          pathChipIds.length < TWO_PIN_COMPONENT_PIN_COUNT ||
          pathChipIds.length % 2 !== 0 ||
          pathChipIds.some((chipId) => usedPathChipIds.has(chipId))
        ) {
          continue
        }

        const mainPinIds: [PinId, PinId] = [
          firstConnection.selfPinId,
          secondConnection.selfPinId,
        ]
        const orderedComponents = getOrderedSeriesComponents({
          inputProblem,
          connectionsByChip,
          mainChipId: mainChip.chipId,
          mainPinIds,
          pathChipIds,
        })
        if (!orderedComponents) continue

        const splitIndex = orderedComponents.length / 2
        const firstBranch = orderedComponents.slice(0, splitIndex)
        const secondBranch = orderedComponents
          .slice(splitIndex)
          .reverse()
          .map((component) => ({
            chipId: component.chipId,
            nearPinId: component.farPinId,
            farPinId: component.nearPinId,
          }))

        groups.push({
          mainChipId: mainChip.chipId,
          mainPinIds,
          branches: [firstBranch, secondBranch],
        })
        for (const chipId of pathChipIds) usedPathChipIds.add(chipId)
      }
    }
  }

  return groups
}
