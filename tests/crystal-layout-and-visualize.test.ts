import { expect, test } from "bun:test"
import { visualizeInputProblem } from "../lib/solvers/LayoutPipelineSolver/visualizeInputProblem"
import { CrystalCircuitLayoutSolver } from "../lib/solvers/PackInnerPartitionsSolver/CrystalCircuitLayoutSolver"
import type {
  InputProblem,
  PartitionInputProblem,
} from "../lib/types/InputProblem"
import type { OutputLayout } from "../lib/types/OutputLayout"
import { getRotatedSize } from "../lib/utils/rotatePinOffset"

test("visualizeInputProblem ignores false netConnMap entries and parses hyphenated IDs", () => {
  const inputProblem: InputProblem = {
    chipMap: {
      "R-1": {
        chipId: "R-1",
        pins: ["R-1.1", "R-1.2", "R-1.missing"],
        size: { x: 1, y: 1 },
      },
      "U-1": {
        chipId: "U-1",
        pins: ["U-1.1", "U-1.2"],
        size: { x: 2, y: 2 },
      },
    },
    chipPinMap: {
      "R-1.1": {
        pinId: "R-1.1",
        offset: { x: -0.5, y: 0 },
        side: "x-",
      },
      "R-1.2": {
        pinId: "R-1.2",
        offset: { x: 0.5, y: 0 },
        side: "x+",
      },
      "U-1.1": {
        pinId: "U-1.1",
        offset: { x: -1, y: 0 },
        side: "x-",
      },
      "U-1.2": {
        pinId: "U-1.2",
        offset: { x: 1, y: 0 },
        side: "x+",
      },
    },
    netMap: {
      "V3-3": { netId: "V3-3" },
      "GND-A": { netId: "GND-A", isGround: true },
    },
    pinStrongConnMap: {
      "R-1.2-U-1.1": true,
    },
    netConnMap: {
      "R-1.1-V3-3": true,
      "U-1.2-V3-3": true,
      "R-1.2-GND-A": false,
      "U-1.1-GND-A": true,
    },
    chipGap: 0.5,
    partitionGap: 1,
  }

  const layout: OutputLayout = {
    chipPlacements: {
      "R-1": { x: 0, y: 0, ccwRotationDegrees: 0 },
      "U-1": { x: 5, y: 0, ccwRotationDegrees: 0 },
    },
    groupPlacements: {},
  }

  const graphics = visualizeInputProblem(inputProblem, layout)
  const labels = (graphics.points ?? []).map((point) => point.label)

  expect(labels).toContain("R-1.1 (V3-3)")
  expect(labels).toContain("U-1.2 (V3-3)")
  expect(labels).toContain("U-1.1 (GND-A)")
  expect(labels).toContain("R-1.2")
  expect(labels).not.toContain("R-1.2 (GND-A)")

  // One net line for V3-3 (R-1.1 <-> U-1.2) and one strong line (R-1.2 <-> U-1.1)
  expect(graphics.lines).toHaveLength(2)
  const strongLine = graphics.lines!.find((line) => !line.strokeColor)
  expect(strongLine?.points).toEqual([
    { x: 0.5, y: 0 },
    { x: 4, y: 0 },
  ])
})

test("CrystalCircuitLayoutSolver separates overlapping series resistors on a vertically locked crystal", () => {
  const partition: PartitionInputProblem = {
    partitionType: "crystal_circuit",
    chipGap: 0.5,
    partitionGap: 1,
    chipMap: {
      X1: {
        chipId: "X1",
        pins: ["X1.1", "X1.2"],
        size: { x: 2, y: 1 },
        isCrystal: true,
        availableRotations: [90],
      },
      C1: {
        chipId: "C1",
        pins: ["C1.1", "C1.2"],
        size: { x: 1, y: 0.6 },
        isCapacitor: true,
        availableRotations: [0, 90, 180, 270],
      },
      C2: {
        chipId: "C2",
        pins: ["C2.1", "C2.2"],
        size: { x: 1, y: 0.6 },
        isCapacitor: true,
        availableRotations: [0, 90, 180, 270],
      },
      R1: {
        chipId: "R1",
        pins: ["R1.1", "R1.2"],
        size: { x: 1, y: 0.6 },
        isResistor: true,
        availableRotations: [0, 90, 180, 270],
      },
      R2: {
        chipId: "R2",
        pins: ["R2.1", "R2.2"],
        size: { x: 1, y: 0.6 },
        isResistor: true,
        availableRotations: [0, 90, 180, 270],
      },
    },
    chipPinMap: {
      "X1.1": { pinId: "X1.1", offset: { x: -1, y: 0 }, side: "x-" },
      "X1.2": { pinId: "X1.2", offset: { x: 1, y: 0 }, side: "x+" },
      "C1.1": { pinId: "C1.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "C1.2": { pinId: "C1.2", offset: { x: 0.5, y: 0 }, side: "x+" },
      "C2.1": { pinId: "C2.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "C2.2": { pinId: "C2.2", offset: { x: 0.5, y: 0 }, side: "x+" },
      "R1.1": { pinId: "R1.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "R1.2": { pinId: "R1.2", offset: { x: 0.5, y: 0 }, side: "x+" },
      "R2.1": { pinId: "R2.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "R2.2": { pinId: "R2.2", offset: { x: 0.5, y: 0 }, side: "x+" },
    },
    netMap: { GND: { netId: "GND", isGround: true } },
    pinStrongConnMap: {
      "X1.1-C1.1": true,
      "X1.2-C2.1": true,
      "X1.1-R1.1": true,
      "X1.2-R2.1": true,
    },
    netConnMap: {
      "C1.2-GND": true,
      "C2.2-GND": true,
    },
    crystalCircuitGroup: {
      crystalCircuitGroupId: "crystal_circuit_X1",
      crystalChipId: "X1",
      activeCrystalPinIds: ["X1.1", "X1.2"],
      loadCaps: [
        { chipId: "C1", signalPinId: "C1.1", groundPinId: "C1.2" },
        { chipId: "C2", signalPinId: "C2.1", groundPinId: "C2.2" },
      ],
      groundNetId: "GND",
      seriesResistors: [
        { chipId: "R1", crystalPinId: "X1.1", connectedPinId: "R1.1" },
        { chipId: "R2", crystalPinId: "X1.2", connectedPinId: "R2.1" },
      ],
    },
  }

  const solver = new CrystalCircuitLayoutSolver({
    partitionInputProblem: partition,
  })
  solver.solve()
  const r1 = solver.layout!.chipPlacements.R1!
  const r2 = solver.layout!.chipPlacements.R2!
  const r1Size = getRotatedSize(
    partition.chipMap.R1!.size,
    r1.ccwRotationDegrees,
  )
  const r2Size = getRotatedSize(
    partition.chipMap.R2!.size,
    r2.ccwRotationDegrees,
  )
  const [left, right] =
    r1.x <= r2.x
      ? [
          { placement: r1, size: r1Size },
          { placement: r2, size: r2Size },
        ]
      : [
          { placement: r2, size: r2Size },
          { placement: r1, size: r1Size },
        ]

  const horizontalGap =
    right.placement.x - right.size.x / 2 - (left.placement.x + left.size.x / 2)
  expect(horizontalGap).toBeGreaterThanOrEqual(partition.chipGap - 1e-6)
  expect((left.placement.x + right.placement.x) / 2).toBeCloseTo(0, 6)
})

test("CrystalCircuitLayoutSolver preserves well-separated series resistor alignment", () => {
  const partition: PartitionInputProblem = {
    partitionType: "crystal_circuit",
    chipGap: 0.5,
    partitionGap: 1,
    chipMap: {
      X1: {
        chipId: "X1",
        pins: ["X1.1", "X1.2"],
        size: { x: 4, y: 1 },
        isCrystal: true,
        availableRotations: [0],
      },
      C1: {
        chipId: "C1",
        pins: ["C1.1", "C1.2"],
        size: { x: 1, y: 0.6 },
        isCapacitor: true,
        availableRotations: [0, 90, 180, 270],
      },
      C2: {
        chipId: "C2",
        pins: ["C2.1", "C2.2"],
        size: { x: 1, y: 0.6 },
        isCapacitor: true,
        availableRotations: [0, 90, 180, 270],
      },
      R1: {
        chipId: "R1",
        pins: ["R1.1", "R1.2"],
        size: { x: 1, y: 0.6 },
        isResistor: true,
        availableRotations: [0, 90, 180, 270],
      },
      R2: {
        chipId: "R2",
        pins: ["R2.1", "R2.2"],
        size: { x: 1, y: 0.6 },
        isResistor: true,
        availableRotations: [0, 90, 180, 270],
      },
    },
    chipPinMap: {
      "X1.1": { pinId: "X1.1", offset: { x: -2, y: 0 }, side: "x-" },
      "X1.2": { pinId: "X1.2", offset: { x: 2, y: 0 }, side: "x+" },
      "C1.1": { pinId: "C1.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "C1.2": { pinId: "C1.2", offset: { x: 0.5, y: 0 }, side: "x+" },
      "C2.1": { pinId: "C2.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "C2.2": { pinId: "C2.2", offset: { x: 0.5, y: 0 }, side: "x+" },
      "R1.1": { pinId: "R1.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "R1.2": { pinId: "R1.2", offset: { x: 0.5, y: 0 }, side: "x+" },
      "R2.1": { pinId: "R2.1", offset: { x: -0.5, y: 0 }, side: "x-" },
      "R2.2": { pinId: "R2.2", offset: { x: 0.5, y: 0 }, side: "x+" },
    },
    netMap: { GND: { netId: "GND", isGround: true } },
    pinStrongConnMap: {
      "X1.1-C1.1": true,
      "X1.2-C2.1": true,
      "X1.1-R1.1": true,
      "X1.2-R2.1": true,
    },
    netConnMap: {
      "C1.2-GND": true,
      "C2.2-GND": true,
    },
    crystalCircuitGroup: {
      crystalCircuitGroupId: "crystal_circuit_X1",
      crystalChipId: "X1",
      activeCrystalPinIds: ["X1.1", "X1.2"],
      loadCaps: [
        { chipId: "C1", signalPinId: "C1.1", groundPinId: "C1.2" },
        { chipId: "C2", signalPinId: "C2.1", groundPinId: "C2.2" },
      ],
      groundNetId: "GND",
      seriesResistors: [
        { chipId: "R1", crystalPinId: "X1.1", connectedPinId: "R1.1" },
        { chipId: "R2", crystalPinId: "X1.2", connectedPinId: "R2.1" },
      ],
    },
  }

  const solver = new CrystalCircuitLayoutSolver({
    partitionInputProblem: partition,
  })
  solver.solve()
  expect(solver.layout!.chipPlacements.R1!.x).toBeCloseTo(-2, 6)
  expect(solver.layout!.chipPlacements.R2!.x).toBeCloseTo(2, 6)
})
