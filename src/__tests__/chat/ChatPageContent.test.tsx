/**
 * @jest-environment jsdom
 */

/**
 * Integration test for the send-message flow (Phase 5).
 * Intent (Rule K9): verify the end-to-end orchestration —
 *   typing + Enter → user bubble → loading dots → assistant bubble.
 * If this passes, the chatStore + services + UI components are wired correctly.
 */

import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

jest.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

jest.mock("@/store/useAuthStore", () => ({
  useAuthStore: (
    selector: (state: { user: { id: string; email: string } }) => unknown,
  ) =>
    selector({ user: { id: "test-user-id", email: "test@example.com" } }),
}));

const mockSendMessage = jest.fn();
const mockGetHistory = jest.fn();
const mockFetchProfile = jest.fn();
const mockSaveProfile = jest.fn();

jest.mock("@/services/chatService", () => ({
  // The real narrow fallback, used only when a result carries no `outcome`.
  legacySendOutcome: jest.requireActual("@/services/chatService").legacySendOutcome,
  chatService: {
    sendMessage: (
      input: Parameters<typeof mockSendMessage>[0],
    ) => mockSendMessage(input),
    getHistory: (
      input: Parameters<typeof mockGetHistory>[0],
    ) => mockGetHistory(input),
  },
}));

jest.mock("@/services/profileService", () => ({
  profileService: {
    fetchProfile: (
      userId: Parameters<typeof mockFetchProfile>[0],
    ) => mockFetchProfile(userId),
    saveProfile: (
      userId: Parameters<typeof mockSaveProfile>[0],
      sessions: Parameters<typeof mockSaveProfile>[1],
    ) => mockSaveProfile(userId, sessions),
  },
}));

import { ChatPageContent } from "@/app/(cyberize)/chat/ChatPageContent";
import { useChatStore } from "@/store/chatStore";

describe("ChatPageContent integration", () => {
  beforeEach(() => {
    mockSendMessage.mockReset();
    mockGetHistory.mockReset();
    mockFetchProfile.mockReset();
    mockSaveProfile.mockReset();
    mockFetchProfile.mockResolvedValue({});
    mockSaveProfile.mockResolvedValue(undefined);
    useChatStore.getState().reset();
  });

  it("send flow: user message appears → assistant response appears", async () => {
    mockSendMessage.mockResolvedValueOnce({
      response: "Hi there",
      session_id: "mock-session-123",
    });
    const user = userEvent.setup();
    render(<ChatPageContent />);

    const input = await screen.findByPlaceholderText(/ask greeting_agent/i);
    await user.type(input, "hello{Enter}");

    // User message bubble appears immediately
    await waitFor(() => {
      expect(screen.getByText("hello")).toBeInTheDocument();
    });

    // Assistant response appears after sendMessage resolves
    await waitFor(() => {
      expect(screen.getByText("Hi there")).toBeInTheDocument();
    });

    expect(mockSendMessage).toHaveBeenCalledWith({
      agent_name: "greeting_agent",
      message: "hello",
      user_id: "test-user-id",
      session_id: null,
    });
  });

  // Web Architect 502 repair (2026-10-28): the chat must DISPLAY the timeout
  // explanation that chatService returns as its D1(b) sentinel, and must not
  // re-send the message on its own.
  describe("timeout messaging reaches the chat bubble", () => {
    const SERVER_504 =
      "Error: Timed out waiting for the agent (HTTP 504). Agent run exceeded its allotted 3630s and was abandoned. The agent may still finish its work in the background, but this reply will not be shown. No automatic retry was made. Check the agent's outputs before resubmitting.";
    const BROWSER_990 =
      "Error: Timed out waiting for the agent after 3690s (browser limit). The agent may still be working in the background. This message was not retried. Check the agent's outputs before resubmitting.";

    it("server 504 explanation is rendered as the assistant reply, sendMessage called once", async () => {
      mockSendMessage.mockResolvedValueOnce({
        response: SERVER_504,
        session_id: "",
      });
      const user = userEvent.setup();
      render(<ChatPageContent />);

      // Roster-independent: the placeholder is `Ask ${selectedAgent}...` and
      // the default agent follows the manifest's first entry.
      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "slow task{Enter}");

      await waitFor(() => {
        expect(
          screen.getByText(/Timed out waiting for the agent \(HTTP 504\)\. Agent run exceeded its allotted 3630s/),
        ).toBeInTheDocument();
      });
      expect(screen.getByText(/Check the agent's outputs before resubmitting/)).toBeInTheDocument();
      expect(screen.queryByText(/Could not reach Agent Service/)).not.toBeInTheDocument();
      expect(mockSendMessage).toHaveBeenCalledTimes(1);
    });

    it("browser's own 3690s timeout wording is rendered, sendMessage called once", async () => {
      mockSendMessage.mockResolvedValueOnce({
        response: BROWSER_990,
        session_id: "",
      });
      const user = userEvent.setup();
      render(<ChatPageContent />);

      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "slow task{Enter}");

      await waitFor(() => {
        expect(
          screen.getByText(/Timed out waiting for the agent after 3690s \(browser limit\)/),
        ).toBeInTheDocument();
      });
      expect(screen.getByText(/This message was not retried/)).toBeInTheDocument();
      expect(mockSendMessage).toHaveBeenCalledTimes(1);
    });
  });

  // Timeout/UI repair (2026-10-29): the elapsed time is measured locally from
  // submit to completion; "Completed" appears only for a real reply.
  describe("local elapsed-time outcome line", () => {
    const HERMES_SENTINEL =
      'Error: Timed out waiting for the agent (agent worker reply limit). The worker stopped waiting and returned "[agent did not reply in time]" instead of an answer. The agent may still be working in the background and may still write its outputs. No automatic retry was made. Check the agent\'s outputs before resubmitting.';

    it("shows a live Working… timer while waiting, then Completed in <elapsed>", async () => {
      let resolveSend: (v: { response: string; session_id: string }) => void = () => {};
      mockSendMessage.mockReturnValueOnce(
        new Promise((r) => {
          resolveSend = r;
        }),
      );
      const user = userEvent.setup();
      render(<ChatPageContent />);

      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "long task{Enter}");

      expect(await screen.findByText(/^Working… \d+s$/)).toBeInTheDocument();
      expect(useChatStore.getState().runStartedAt).not.toBeNull();

      resolveSend({ response: "Real answer", session_id: "s-1", outcome: "completed" } as never);

      expect(await screen.findByText(/^Completed in \d+s$/)).toBeInTheDocument();
      expect(screen.getByText("Real answer")).toBeInTheDocument();
      expect(screen.queryByText(/^Working…/)).not.toBeInTheDocument();
      expect(useChatStore.getState().runStartedAt).toBeNull();
      expect(useChatStore.getState().lastRun).toMatchObject({
        outcome: "completed",
        sessionId: "s-1",
      });
      expect(mockSendMessage).toHaveBeenCalledTimes(1);
    });

    it("Hermes timeout sentinel: Timed out after <elapsed>, never Completed, no retry", async () => {
      mockSendMessage.mockResolvedValueOnce({
        response: HERMES_SENTINEL,
        session_id: "",
        outcome: "timed_out",
      });
      const user = userEvent.setup();
      render(<ChatPageContent />);

      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "slow task{Enter}");

      expect(
        await screen.findByText(/^Timed out after \d+s — not completed\./),
      ).toBeInTheDocument();
      expect(screen.getByText(/agent worker reply limit/)).toBeInTheDocument();
      expect(screen.getByText(/may still be working in the background\. Check its/)).toBeInTheDocument();
      expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
      expect(mockSendMessage).toHaveBeenCalledTimes(1);
    });

    it("other failure sentinel: Failed after <elapsed>, never Completed", async () => {
      mockSendMessage.mockResolvedValueOnce({
        response: "Error: Could not reach Agent Service. Details: HTTP 502: boom",
        session_id: "",
        outcome: "failed",
      });
      const user = userEvent.setup();
      render(<ChatPageContent />);

      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "task{Enter}");

      expect(await screen.findByText(/^Failed after \d+s — not completed\./)).toBeInTheDocument();
      expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
      expect(mockSendMessage).toHaveBeenCalledTimes(1);
    });

    it("explicit failed outcome for '[agent processing failed]' → Failed after, never Completed", async () => {
      mockSendMessage.mockResolvedValueOnce({
        response:
          'Error: The agent worker reported a failure ("[agent processing failed]") instead of an answer. The agent may have stopped, or may still be working in the background. No automatic retry was made. Check the agent\'s outputs before resubmitting.',
        session_id: "",
        outcome: "failed",
      });
      const user = userEvent.setup();
      render(<ChatPageContent />);

      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "task{Enter}");

      expect(await screen.findByText(/^Failed after \d+s — not completed\./)).toBeInTheDocument();
      expect(screen.getByText(/agent worker reported a failure/)).toBeInTheDocument();
      expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
      expect(mockSendMessage).toHaveBeenCalledTimes(1);
    });

    it('agent prose starting with "Error:" (explicit completed) is shown verbatim as Completed', async () => {
      const prose = "Error: handling in the form was missing; I added a fallback.";
      mockSendMessage.mockResolvedValueOnce({ response: prose, session_id: "s-2", outcome: "completed" });
      const user = userEvent.setup();
      render(<ChatPageContent />);

      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "task{Enter}");

      expect(await screen.findByText(/^Completed in \d+s$/)).toBeInTheDocument();
      expect(screen.getByText(/handling in the form was missing/)).toBeInTheDocument();
      expect(screen.queryByText(/not completed/)).not.toBeInTheDocument();
    });

    it('legacy result without an outcome: "Error:" prose is NOT Failed by prefix; a bare marker is not Completed', async () => {
      mockSendMessage.mockResolvedValueOnce({
        response: "Error: messages from the API are now logged.",
        session_id: "s-3",
      });
      const user = userEvent.setup();
      const { unmount } = render(<ChatPageContent />);

      const input = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input, "task{Enter}");
      expect(await screen.findByText(/^Completed in \d+s$/)).toBeInTheDocument();
      unmount();

      useChatStore.getState().reset();
      mockSendMessage.mockResolvedValueOnce({ response: "[agent processing failed]", session_id: "" });
      render(<ChatPageContent />);
      const input2 = await screen.findByPlaceholderText(/^Ask .+\.\.\.$/);
      await user.type(input2, "task{Enter}");
      expect(await screen.findByText(/^Failed after \d+s — not completed\./)).toBeInTheDocument();
      expect(screen.queryByText(/Completed in/)).not.toBeInTheDocument();
    });
  });
});
