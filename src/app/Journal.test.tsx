import { afterEach, expect, test, vi } from "vitest";
import { Children, isValidElement, type ReactNode } from "react";
import Journal from "./Journal";

let unmount: () => void;
// Capture the component's effect cleanup without requiring a DOM emulator.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => () => void) => {
    unmount = effect();
  },
}));

function recordButton(node: ReactNode): (() => void) | undefined {
  for (const child of Children.toArray(node)) {
    if (
      !isValidElement<{
        children?: ReactNode;
        "aria-label"?: string;
        onClick?: () => void;
      }>(child)
    )
      continue;
    if (child.props["aria-label"] === "Record set") return child.props.onClick;
    const found = recordButton(child.props.children);
    if (found) return found;
  }
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
test.each([false, true])(
  "unmount cleans up recording or pending review (ended=%s)",
  (ended) => {
    vi.useFakeTimers();
    const abort = vi.fn();
    class Engine {
      abort = abort;
      onresult!: (event: unknown) => void;
      onend!: () => void;
      start() {
        this.onresult({
          resultIndex: 0,
          results: [[{ transcript: "Bench press 60 kg 10 reps" }]],
        });
        if (ended) this.onend();
      }
    }
    vi.stubGlobal("window", {
      SpeechRecognition: Engine,
      setTimeout,
      clearTimeout,
    });
    const start = recordButton(Journal());
    expect(start).toBeDefined();
    start!();
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(abort).toHaveBeenCalledTimes(ended ? 0 : 1);
    expect(vi.getTimerCount()).toBe(0);
  },
);
