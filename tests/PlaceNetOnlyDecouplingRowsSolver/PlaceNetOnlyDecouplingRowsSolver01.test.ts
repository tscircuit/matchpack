import { expect, test } from "bun:test"
import { LayoutPipelineSolver } from "lib/solvers/LayoutPipelineSolver/LayoutPipelineSolver"
import type { InputProblem } from "lib/types/InputProblem"

const inputProblem: InputProblem = {
  chipMap: {
    U1: {
      chipId: "U1",
      pins: ["U1.gnd", "U1.power", "U1.out"],
      size: { x: 1.2, y: 1.6 },
      availableRotations: [0],
    },
    C1: {
      chipId: "C1",
      pins: ["C1.1", "C1.2"],
      size: { x: 0.6, y: 0.84 },
      isCapacitor: true,
      availableRotations: [270],
    },
    C2: {
      chipId: "C2",
      pins: ["C2.1", "C2.2"],
      size: { x: 0.6, y: 0.84 },
      isCapacitor: true,
      availableRotations: [270],
    },
    C3: {
      chipId: "C3",
      pins: ["C3.1", "C3.2"],
      size: { x: 0.6, y: 0.84 },
      isCapacitor: true,
      availableRotations: [270],
    },
  },
  chipPinMap: {
    "U1.gnd": {
      pinId: "U1.gnd",
      offset: { x: -1, y: 0 },
      side: "x-",
    },
    "U1.power": {
      pinId: "U1.power",
      offset: { x: 1, y: 0.1 },
      side: "x+",
    },
    "U1.out": {
      pinId: "U1.out",
      offset: { x: 1, y: -0.1 },
      side: "x+",
    },
    "C1.1": {
      pinId: "C1.1",
      offset: { x: -0.3, y: 0 },
      side: "x-",
    },
    "C1.2": {
      pinId: "C1.2",
      offset: { x: 0.3, y: 0 },
      side: "x+",
    },
    "C2.1": {
      pinId: "C2.1",
      offset: { x: -0.3, y: 0 },
      side: "x-",
    },
    "C2.2": {
      pinId: "C2.2",
      offset: { x: 0.3, y: 0 },
      side: "x+",
    },
    "C3.1": {
      pinId: "C3.1",
      offset: { x: -0.3, y: 0 },
      side: "x-",
    },
    "C3.2": {
      pinId: "C3.2",
      offset: { x: 0.3, y: 0 },
      side: "x+",
    },
  },
  netMap: {
    ground: {
      netId: "ground",
      isGround: true,
    },
    power: {
      netId: "power",
      isPositiveVoltageSource: true,
    },
  },
  pinStrongConnMap: {
    "U1.out-C1.1": true,
    "C1.1-U1.out": true,
  },
  netConnMap: {
    "U1.gnd-ground": true,
    "U1.power-power": true,
    "C1.2-ground": true,
    "C2.1-power": true,
    "C2.2-ground": true,
    "C3.1-power": true,
    "C3.2-ground": true,
  },
  chipGap: 0.6,
  decouplingCapsGap: 0.4,
  partitionGap: 1.2,
}

test("places a net-only decoupling row after a direct connection", () => {
  const solver = new LayoutPipelineSolver(inputProblem)
  solver.solve()

  const layout = solver.getOutputLayout()
  const mainPartitionRight = Math.max(
    layout.chipPlacements.U1!.x + 0.6,
    layout.chipPlacements.C1!.x + 0.42,
  )
  const weakPartitionLeft = Math.min(
    layout.chipPlacements.C2!.x - 0.42,
    layout.chipPlacements.C3!.x - 0.42,
  )

  expect(weakPartitionLeft - mainPartitionRight).toBeCloseTo(
    inputProblem.chipGap,
  )
  expect(layout.chipPlacements.C2!.y).toBeCloseTo(layout.chipPlacements.C1!.y)
  expect(layout.chipPlacements.C2!.x).toBeGreaterThan(
    layout.chipPlacements.C1!.x,
  )
  expect(solver.checkForOverlaps(layout)).toEqual([])
})

const rotatedProblem = (
  rotation: 0 | 90 | 180 | 270,
  withNeighbor: boolean,
) => {
  const problem = structuredClone(inputProblem)
  problem.chipMap.U1!.availableRotations = [rotation]
  if (!withNeighbor) {
    delete problem.chipMap.C1
    delete problem.chipPinMap["C1.1"]
    delete problem.chipPinMap["C1.2"]
    delete problem.netConnMap["C1.2-ground"]
    problem.pinStrongConnMap = {}
  }
  return problem
}

// U1's local x+ rail faces right, up, left and down respectively.
// All caps stay at 270 degrees (half extents 0.42 x 0.3).
for (const [rotation, axis, sign] of [
  [0, "x", 1],
  [90, "y", 1],
  [180, "x", -1],
  [270, "y", -1],
] as const) {
  for (const withNeighbor of [true, false]) {
    const anchor = withNeighbor ? "C1" : "U1"
    test(`places the rail row beyond ${anchor} with U1 rotated ${rotation} degrees`, () => {
      const problem = rotatedProblem(rotation, withNeighbor)
      const solver = new LayoutPipelineSolver(problem)
      solver.solve()
      expect(solver.solved).toBe(true)
      const layout = solver.getOutputLayout()
      const { U1, C1, C2, C3 } = layout.chipPlacements
      expect(U1!.ccwRotationDegrees).toBe(rotation)
      expect(C2!.ccwRotationDegrees).toBe(270)
      expect(C3!.ccwRotationDegrees).toBe(270)
      expect(C2!.y).toBeCloseTo(C3!.y)
      expect(C3!.x - C2!.x).toBeCloseTo(0.84 + problem.decouplingCapsGap!)
      const halfCap = axis === "x" ? 0.42 : 0.3
      const edge = withNeighbor
        ? sign * C1![axis] + halfCap
        : sign * U1![axis] + 0.6
      const nearest = Math.min(sign * C2![axis], sign * C3![axis]) - halfCap
      expect(nearest - edge).toBeCloseTo(
        withNeighbor ? problem.chipGap : problem.partitionGap,
      )
      if (axis === "y") {
        expect((C2!.x + C3!.x) / 2).toBeCloseTo(
          layout.chipPlacements[anchor]!.x,
        )
      } else if (withNeighbor) {
        expect(C2!.y).toBeCloseTo(C1!.y)
      }
      expect(solver.checkForOverlaps(layout)).toEqual([])
    })
  }
}

test("does not translate a row containing a fixed capacitor", () => {
  const problem = rotatedProblem(90, false)
  problem.chipMap.C2!.fixedPosition = { x: 12, y: 13 }
  const solver = new LayoutPipelineSolver(problem)
  solver.solve()
  expect(solver.solved).toBe(true)
  const layout = solver.getOutputLayout()
  expect(layout.chipPlacements.C2!.x).toBeCloseTo(12)
  expect(layout.chipPlacements.C2!.y).toBeCloseTo(13)
  expect(solver.checkForOverlaps(layout)).toEqual([])
})

test("anchors the rotated row to the outer neighbor in either connection order", () => {
  const problem = rotatedProblem(90, true)
  problem.chipMap.U1!.pins.push("U1.alt")
  problem.chipPinMap["U1.alt"] = {
    pinId: "U1.alt",
    side: "x+",
    offset: { x: 1, y: 0.7 },
  }
  problem.chipMap.C4 = {
    ...problem.chipMap.C1!,
    chipId: "C4",
    pins: ["C4.1", "C4.2"],
  }
  for (const pin of ["1", "2"]) {
    const pinId = `C4.${pin}`
    problem.chipPinMap[pinId] = {
      ...problem.chipPinMap[`C1.${pin}`]!,
      pinId,
    }
  }
  problem.netConnMap["C4.2-ground"] = true
  const alternate = { "U1.alt-C4.1": true, "C4.1-U1.alt": true }
  const original = problem.pinStrongConnMap

  for (const pinStrongConnMap of [
    { ...original, ...alternate },
    { ...alternate, ...original },
  ]) {
    const solver = new LayoutPipelineSolver({ ...problem, pinStrongConnMap })
    solver.solve()
    expect(solver.solved).toBe(true)
    const layout = solver.getOutputLayout()
    const { C1, C2, C3, C4 } = layout.chipPlacements
    expect(C1!.y).toBeGreaterThan(C4!.y)
    expect((C2!.x + C3!.x) / 2).toBeCloseTo(C1!.x)
    expect(solver.checkForOverlaps(layout)).toEqual([])
  }
})
