import { describe, expect, test } from "bun:test"
import { groupGroundedCapacitorsByNetPair } from "../../lib/solvers/IdentifyDecouplingCapsSolver/groupGroundedCapacitorsByNetPair"
import type { InputProblem } from "../../lib/types/InputProblem"
import { getDecouplingRailNetId } from "../../lib/utils/getDecouplingRailNetId"
import {
  getRotatedSize,
  rotatePinOffset,
} from "../../lib/utils/rotatePinOffset"

const baseProblem = (): InputProblem => ({
  chipMap: {},
  chipPinMap: {},
  netMap: {
    VCC: { netId: "VCC", isPositiveVoltageSource: true },
    GND: { netId: "GND", isGround: true },
    RAIL_A: { netId: "RAIL_A" },
  },
  pinStrongConnMap: {},
  netConnMap: {},
  chipGap: 0.4,
  partitionGap: 1,
})

describe("groupGroundedCapacitorsByNetPair", () => {
  test("groups grounded capacitors on the same unordered net pair", () => {
    const groups = groupGroundedCapacitorsByNetPair({
      groundedCapacitorsWithoutPowerMetadata: [
        { capacitorChipId: "C1", netPair: ["RAIL_A", "GND"] },
        { capacitorChipId: "C2", netPair: ["GND", "RAIL_A"] },
      ],
    })

    expect(groups).toHaveLength(1)
    expect(groups[0]!.capacitorChipIds).toEqual(["C1", "C2"])
  })
})

describe("getDecouplingRailNetId", () => {
  test("deduplicates repeated net IDs when resolving positive or inferred rail nets", () => {
    const inputProblem = baseProblem()

    expect(
      getDecouplingRailNetId({
        inputProblem,
        netIds: ["VCC", "VCC", "GND"],
      }),
    ).toBe("VCC")

    expect(
      getDecouplingRailNetId({
        inputProblem,
        netIds: ["RAIL_A", "GND", "GND"],
      }),
    ).toBe("RAIL_A")
  })
})

describe("rotatePinOffset", () => {
  test("does not produce negative zero coordinates on 90/180/270 rotations", () => {
    const rot90 = rotatePinOffset({ x: 1, y: 0 }, 90)
    expect(Object.is(rot90.x, -0)).toBe(false)
    expect(rot90).toEqual({ x: 0, y: 1 })

    const rot180 = rotatePinOffset({ x: 1, y: 0 }, 180)
    expect(Object.is(rot180.y, -0)).toBe(false)
    expect(rot180).toEqual({ x: -1, y: 0 })

    const rot270 = rotatePinOffset({ x: 0, y: 1 }, 270)
    expect(Object.is(rot270.y, -0)).toBe(false)
    expect(rot270).toEqual({ x: 1, y: 0 })

    expect(rotatePinOffset({ x: 1, y: 2 }, Number.NaN)).toEqual({ x: 1, y: 2 })
    expect(getRotatedSize({ x: 3, y: 5 }, Number.NaN)).toEqual({ x: 3, y: 5 })
  })
})
