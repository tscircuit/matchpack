import { expect, test } from "bun:test"
import { LayoutPipelineSolver } from "lib/solvers/LayoutPipelineSolver/LayoutPipelineSolver"
import { findParallelSeriesBranchGroups } from "lib/solvers/PackInnerPartitionsSolver/findParallelSeriesBranchGroups"
import { layoutParallelSeriesBranchGroup } from "lib/solvers/PackInnerPartitionsSolver/layoutParallelSeriesBranchGroup"
import type { InputProblem } from "lib/types/InputProblem"
import type { Placement } from "lib/types/OutputLayout"
import { rotatePinOffset } from "lib/utils/rotatePinOffset"
import fixture from "../../pages/repros/repro-si7021/si7021-matchpack-input.json"

const makeProblem = () => structuredClone(fixture) as InputProblem

test("Si7021 keeps both pull-ups between the sensor and their jumper in pin order", async () => {
  const input = makeProblem()
  const solver = new LayoutPipelineSolver(input)
  solver.solve()
  expect(solver.solved).toBe(true)
  const layout = solver.getOutputLayout()
  const p = layout.chipPlacements
  expect(solver.checkForOverlaps(layout)).toEqual([])
  expect(p.R1!.x).toBeCloseTo(p.R2!.x)
  expect(p.R1!.y - p.R2!.y).toBeCloseTo(
    input.chipGap + fixture.chipMap.R1.size.x,
  )
  expect(p.SJ1!.y).toBeCloseTo((p.R1!.y + p.R2!.y) / 2)

  const pin = (id: string) => {
    const placement = p[id.split(".")[0]!]!
    const offset = rotatePinOffset(
      input.chipPinMap[id]!.offset,
      placement.ccwRotationDegrees,
    )
    return { x: placement.x + offset.x, y: placement.y + offset.y }
  }
  expect(pin("SJ1.3").y).toBeGreaterThan(pin("SJ1.1").y)
  for (const part of ["R1", "R2"]) {
    expect(pin(part + ".1").x - pin("U1.4").x).toBeCloseTo(input.chipGap)
    expect(pin(part + ".2").x).toBeGreaterThan(pin(part + ".1").x)
    expect(
      p.SJ1!.x - fixture.chipMap.SJ1.size.x / 2 - pin(part + ".2").x,
    ).toBeCloseTo(input.chipGap)
  }
  await expect(solver).toMatchSolverSnapshot(import.meta.path, {
    svgWidth: 900,
    svgHeight: 360,
  })
})

// Exercise the refinement separately, without depending on generic packing order.
const placement = (x: number, y: number, ccwRotationDegrees = 0) => ({
  x,
  y,
  ccwRotationDegrees,
})
const scattered = {
  U1: placement(0, 0),
  R1: placement(4, -3),
  R2: placement(4, 3),
  SJ1: placement(7, 0),
  C2: placement(-3, 0),
}
const refine = (
  inputProblem: InputProblem,
  chipPlacements: Record<string, Placement> = scattered,
) => {
  const [group] = findParallelSeriesBranchGroups(inputProblem)
  return layoutParallelSeriesBranchGroup({
    group: group!,
    inputProblem,
    chipPlacements,
  })
}

test("rotated anchor and reversed connection keys keep the same correspondence", () => {
  const input = makeProblem()
  input.pinStrongConnMap = Object.fromEntries(
    Object.keys(input.pinStrongConnMap)
      .reverse()
      .map((key) => [key.split("-").reverse().join("-"), true]),
  )
  const moved = refine(input, { ...scattered, U1: placement(0, 0, 90) })!
  expect(moved.R1!.x).toBeLessThan(moved.R2!.x)
  expect(moved.R1!.y).toBeCloseTo(moved.R2!.y)
  expect(moved.SJ1!.y).toBeGreaterThan(moved.R1!.y)
  expect(moved.SJ1!.ccwRotationDegrees).toBe(180)
})

test("fixed parts and extra point-to-point connections exclude the jumper pair", () => {
  for (const id of ["R1", "SJ1"]) {
    const input = makeProblem()
    input.chipMap[id]!.fixedPosition = { x: 4, y: 4 }
    expect(findParallelSeriesBranchGroups(input)).toHaveLength(0)
  }
  const extra = makeProblem()
  extra.pinStrongConnMap["SJ1.2-U1.1"] = true
  expect(findParallelSeriesBranchGroups(extra)).toHaveLength(0)
})

test("keep the packed layout on blocked lanes, locked rotations, or no length improvement", () => {
  const input = makeProblem()
  const candidate = refine(input)!
  expect(Object.keys(candidate).sort()).toEqual(["R1", "R2", "SJ1"])
  expect(refine(input, { ...scattered, ...candidate })).toBeNull()
  expect(refine(input, { ...scattered, C2: candidate.SJ1! })).toBeNull()
  for (const id of ["R1", "SJ1"]) {
    const locked = makeProblem()
    locked.chipMap[id]!.availableRotations = [0]
    expect(refine(locked)).toBeNull()
  }
})

test("a zero gap allows touching but not overlapping a neighbour", () => {
  const input = makeProblem()
  input.chipGap = 0
  const candidate = refine(input)!
  expect(refine(input, { ...scattered, C2: candidate.SJ1! })).toBeNull()
})

for (const rotation of [0, 90, 180, 270] as const) {
  test(`jumper follows the declared side of a tall chip at ${rotation} degrees`, () => {
    const input = makeProblem()
    input.chipMap.U1!.size.y = 2.8
    input.chipMap.U1!.availableRotations = [rotation]
    // Both pins face right even though their vertical offset exceeds x.
    input.chipPinMap["U1.3"]!.offset.y = -1.2
    input.chipPinMap["U1.4"]!.offset.y = 1.2
    const solver = new LayoutPipelineSolver(input)
    solver.solve()
    expect(solver.solved).toBe(true)
    const layout = solver.getOutputLayout()
    const { U1, R1, R2, SJ1 } = layout.chipPlacements
    expect(U1!.ccwRotationDegrees).toBe(rotation)
    const local = (p: Placement) =>
      rotatePinOffset({ x: p.x - U1!.x, y: p.y - U1!.y }, -rotation)
    expect(local(R1!).x).toBeCloseTo(local(R2!).x)
    expect(local(R1!).x).toBeGreaterThan(1)
    expect(local(R1!).y).toBeCloseTo(1.2)
    expect(local(R2!).y).toBeCloseTo(-1.2)
    expect(local(SJ1!).x).toBeGreaterThan(local(R1!).x)
    expect(local(SJ1!).y).toBeCloseTo(0)
    expect(solver.checkForOverlaps(layout)).toEqual([])
  })
}
