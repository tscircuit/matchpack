import { expect, test } from "bun:test"
import { LayoutPipelineSolver } from "../../lib/solvers/LayoutPipelineSolver/LayoutPipelineSolver"
import type { InputProblem } from "../../lib/types/InputProblem"
import input from "../assets/repro-lm386-audio-amp-component-overlap.input.json"

// Captured from the exact Lm386AudioAmplifier TSX in @tscircuit/core.
// Keep C_GAIN clear of R_ZOBEL and C_BYPASS clear of C_OUT after
// aligning the chip-connected grounded branches.
test("LM386 audio amplifier components remain collision-free after layout", async () => {
  const solver = new LayoutPipelineSolver(input as InputProblem)
  solver.solve()

  expect(solver.solved).toBe(true)
  expect(solver.failed).toBe(false)

  const overlaps = solver.checkForOverlaps(solver.getOutputLayout())
  expect(overlaps).toHaveLength(0)

  await expect(solver).toMatchSolverSnapshot(import.meta.path, {
    svgWidth: 1200,
    svgHeight: 800,
  })
})

test("keeps a rotated LM386 supply row clear of the Zobel network", () => {
  const problem = structuredClone(input) as InputProblem
  problem.chipMap.U1!.availableRotations = [270]
  problem.chipGap = 0.8

  const solver = new LayoutPipelineSolver(problem)
  solver.solve()
  expect(solver.solved).toBe(true)
  const layout = solver.getOutputLayout()
  const { C_VS, C_DEC, R_GAIN } = layout.chipPlacements
  expect((C_VS!.x + C_DEC!.x) / 2).toBeCloseTo(R_GAIN!.x)
  expect(solver.checkForOverlaps(layout)).toEqual([])
})

test("keeps the grounded load together and off the supply row at a tight gap", () => {
  const problem = structuredClone(input) as InputProblem
  problem.chipMap.U1!.availableRotations = [270]
  problem.chipGap = 0.4
  const solver = new LayoutPipelineSolver(problem)
  solver.solve()
  expect(solver.solved).toBe(true)
  const layout = solver.getOutputLayout()
  const { C_OUT, R_LOAD } = layout.chipPlacements
  expect(R_LOAD!.x).toBeCloseTo(C_OUT!.x)
  expect(R_LOAD!.y).toBeLessThan(C_OUT!.y)
  expect(solver.checkForOverlaps(layout)).toEqual([])
})
