import { expect, test } from "bun:test"
import { LayoutPipelineSolver } from "lib/solvers/LayoutPipelineSolver/LayoutPipelineSolver"
import type { InputProblem } from "lib/types/InputProblem"
import { normalizeSide } from "lib/types/Side"

const problem: InputProblem = {
  chipMap: {
    C1: { chipId: "C1", pins: ["P1", "P2"], size: { x: 2.0, y: 1.0 } },
  },
  chipPinMap: {
    P1: { pinId: "P1", offset: { x: 0, y: 0 }, side: normalizeSide("left") },
    P2: {
      pinId: "P2",
      offset: { x: 10, y: 10 },
      side: normalizeSide("right"),
    },
  },
  netMap: {
    N1: { netId: "N1" },
  },
  pinStrongConnMap: {},
  netConnMap: {
    "P1-N1": true,
    "P3-N1": true,
  },
  chipGap: 0.2,
  partitionGap: 2,
}

test(
  "solveUntilPhase stops when the pipeline solves or fails before the phase is reached",
  () => {
    const solver = new LayoutPipelineSolver(problem)
    const startedAt = Date.now()

    // No such phase exists, so the loop can only exit through the solved/failed
    // guard. Before the fix this spun forever on a no-op step().
    solver.solveUntilPhase("aPhaseThatDoesNotExist")

    expect(Date.now() - startedAt).toBeLessThan(5000)
    expect(solver.solved || solver.failed).toBe(true)
  },
  15000,
)
