/**
 * @jest-environment jsdom
 */

/**
 * Timeout/UI repair (2026-10-29) — the waiting display.
 * Intent (Rule K9): while a send is in flight the thread shows an animated
 * indicator with a live local timer ("Working… 2m 14s"); afterwards one line
 * states the real outcome with the elapsed time. "Completed" is reserved for
 * a real reply — a timeout or failure says "not completed" and that the agent
 * may still be working. Nothing here estimates progress.
 */

import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";

jest.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

import { MessageList, formatElapsed } from "@/app/(cyberize)/chat/MessageList";
import { useChatStore } from "@/store/chatStore";

const T0 = new Date("2026-10-29T12:00:00Z").getTime();

describe("formatElapsed", () => {
  it.each([
    [0, "0s"],
    [999, "0s"],
    [45_000, "45s"],
    [60_000, "1m 0s"],
    [134_000, "2m 14s"],
    [990_000, "16m 30s"],
    [1_890_000, "31m 30s"],
    [2_790_000, "46m 30s"],
    [3_599_000, "59m 59s"],
    [3_600_000, "1h 0m 0s"],
    [3_690_000, "1h 1m 30s"],
  ])("%ims → %s", (ms, out) => {
    expect(formatElapsed(ms)).toBe(out);
  });
});

describe("MessageList run status (local elapsed time)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(T0);
    localStorage.clear();
    useChatStore.getState().reset();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const agent = () => useChatStore.getState().selectedAgent;
  const seedThread = () =>
    useChatStore.getState().setMessagesForAgent(agent(), [
      { role: "user", content: "build it" },
    ]);

  it("ticks Working… from the submit time: 0s → 2m 14s", () => {
    seedThread();
    useChatStore.getState().setLoading(true);
    useChatStore.getState().setRunStartedAt(T0);

    render(<MessageList />);
    expect(screen.getByText("Working… 0s")).toBeInTheDocument();
    const status = screen.getByRole("status", { name: "Agent is working" });
    // Visible rotating spinner (lucide, ~22px), still under reduced motion.
    const spinner = status.querySelector("svg");
    expect(spinner).not.toBeNull();
    expect(spinner).toHaveAttribute("aria-hidden", "true");
    expect(spinner).toHaveAttribute("width", "22");
    expect(spinner).toHaveClass("animate-spin", "motion-reduce:animate-none");
    // Fixed-height row: no layout jump when it mounts/unmounts.
    expect(status).toHaveClass("h-9");

    act(() => {
      jest.advanceTimersByTime(134_000);
    });
    expect(screen.getByText("Working… 2m 14s")).toBeInTheDocument();
    expect(screen.queryByText(/Completed/)).not.toBeInTheDocument();
  });

  it("completed run: Completed in 2m 14s", () => {
    seedThread();
    useChatStore.getState().setLastRun({
      agent: agent(),
      sessionId: "",
      outcome: "completed",
      elapsedMs: 134_000,
    });

    render(<MessageList />);
    expect(screen.getByText("Completed in 2m 14s")).toBeInTheDocument();
    expect(screen.queryByText(/not completed/)).not.toBeInTheDocument();
  });

  it("input-required run: Replied in <elapsed> — needs your input; never Completed in", () => {
    seedThread();
    useChatStore.getState().setLastRun({
      agent: agent(),
      sessionId: "",
      outcome: "input_required",
      elapsedMs: 21_000,
    });

    render(<MessageList />);
    expect(screen.getByText(/Replied in 21s — needs your input/)).toBeInTheDocument();
    expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not completed/)).not.toBeInTheDocument();
  });

  it("timed-out run: elapsed time + not completed + may still be working; never Completed in", () => {
    seedThread();
    useChatStore.getState().setLastRun({
      agent: agent(),
      sessionId: "",
      outcome: "timed_out",
      elapsedMs: 301_000,
    });

    render(<MessageList />);
    expect(screen.getByText(/^Timed out after 5m 1s — not completed\./)).toBeInTheDocument();
    expect(screen.getByText(/may still be working in the background/)).toBeInTheDocument();
    expect(screen.getByText(/nothing was retried automatically/)).toBeInTheDocument();
    expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
  });

  it("failed run: Failed after <elapsed> — not completed", () => {
    seedThread();
    useChatStore.getState().setLastRun({
      agent: agent(),
      sessionId: "",
      outcome: "failed",
      elapsedMs: 3_000,
    });

    render(<MessageList />);
    expect(screen.getByText(/^Failed after 3s — not completed\./)).toBeInTheDocument();
    expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
  });

  it("the outcome line stays with its own thread (other session → hidden)", () => {
    seedThread();
    useChatStore.getState().setSession(agent(), "session-B");
    useChatStore.getState().setLastRun({
      agent: agent(),
      sessionId: "session-A",
      outcome: "completed",
      elapsedMs: 5_000,
    });

    render(<MessageList />);
    expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
  });

  it("run state is never persisted", () => {
    useChatStore.getState().setRunStartedAt(T0);
    useChatStore.getState().setLastRun({
      agent: agent(),
      sessionId: "",
      outcome: "completed",
      elapsedMs: 1,
    });
    const persisted = Object.keys(localStorage)
      .map((k) => localStorage.getItem(k) ?? "")
      .join("");
    expect(persisted).toMatch(/agentSessions/); // the persist write did happen
    expect(persisted).not.toMatch(/runStartedAt|lastRun/);
  });
});
