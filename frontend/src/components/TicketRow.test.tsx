import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TicketRow } from "./TicketRow";
import type { Ticket } from "@/types";

const ticket: Ticket = {
  id: 42,
  app_id: 1,
  app_name: "FitTrack",
  kind_id: 3,
  kind_name: "bug",
  name: "Ada Lovelace",
  email: "ada@example.com",
  message: "Crash on launch after the latest update.",
  status: "new",
  priority: "high",
  created_at: "2026-03-05 08:07:09",
};

function setup(overrides: Partial<Ticket> = {}) {
  const handlers = {
    onUpdate: vi.fn(),
    onDelete: vi.fn(),
    onEdit: vi.fn(),
  };
  render(<TicketRow ticket={{ ...ticket, ...overrides }} {...handlers} />);
  return handlers;
}

describe("TicketRow", () => {
  it("shows the ticket identity, message, and priority", () => {
    setup();
    expect(screen.getByText("0042")).toBeInTheDocument();
    expect(screen.getByText("FitTrack")).toBeInTheDocument();
    expect(screen.getByText("Bug")).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(
      screen.getByText("Crash on launch after the latest update."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Priority: High")).toBeInTheDocument();
    expect(screen.getByText("Mar 5, 08:07")).toBeInTheDocument();
  });

  it("falls back to Anonymous when no name was left", () => {
    setup({ name: "" });
    expect(screen.getByText("Anonymous")).toBeInTheDocument();
  });

  it("requires confirmation before deleting", async () => {
    const user = userEvent.setup();
    const { onDelete } = setup();

    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /delete ticket/i }));
    expect(onDelete).toHaveBeenCalledWith(42);
  });

  it("cancelling the confirmation keeps the ticket", async () => {
    const user = userEvent.setup();
    const { onDelete } = setup();

    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("forwards status and priority changes to onUpdate", async () => {
    const user = userEvent.setup();
    const { onUpdate } = setup();

    await user.click(screen.getByRole("combobox", { name: /status for fittrack #42/i }));
    await user.click(screen.getByRole("option", { name: "In Progress" }));
    expect(onUpdate).toHaveBeenCalledWith(42, { status: "in_progress" });

    await user.click(
      screen.getByRole("combobox", { name: /priority for fittrack #42/i }),
    );
    await user.click(screen.getByRole("option", { name: "Low" }));
    expect(onUpdate).toHaveBeenCalledWith(42, { priority: "low" });
  });

  it("passes the ticket to onEdit", async () => {
    const user = userEvent.setup();
    const { onEdit } = setup();

    await user.click(screen.getByRole("button", { name: /edit/i }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 42 }));
  });
});
