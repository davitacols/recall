import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import api from "../services/api";
import KanbanBoard from "./KanbanBoardFull";

jest.mock("../services/api", () => ({ get: jest.fn(), post: jest.fn() }));

const ready = {
  id: 7, key: "OAK-7", title: "Review maker agreement", status: "todo",
  assignee: "David", allowed_transitions: [{ status: "in_review", requires_comment: true }],
};
const reviewing = {
  id: 8, key: "OAK-8", title: "Approve delivery checklist", status: "in_review", assignee: "Barack",
};
const board = {
  id: 2, project_id: 37, project_name: "Oakveri", name: "Delivery board",
  columns: [
    { id: 1, name: "To do", status: "todo", issues: [ready] },
    { id: 2, name: "In review", status: "in_review", issues: [reviewing] },
  ],
};

function renderBoard() {
  return render(
    <MemoryRouter initialEntries={["/boards/2"]}>
      <Routes><Route path="/boards/:boardId" element={<KanbanBoard />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  api.get.mockResolvedValue({ data: board });
  api.post.mockResolvedValue({ data: {} });
});

test("assignee and issue search filters narrow the board and can be cleared", async () => {
  renderBoard();
  await screen.findByRole("link", { name: ready.title });
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by assignee" }), { target: { value: "Barack" } });
  expect(screen.queryByRole("link", { name: ready.title })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search board" }), { target: { value: "missing" } });
  expect(screen.queryByRole("link", { name: reviewing.title })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByRole("link", { name: ready.title })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: reviewing.title })).toBeInTheDocument();
});

test("a move from the card still uses the workflow comment and server route", async () => {
  renderBoard();
  await screen.findByRole("link", { name: ready.title });
  fireEvent.change(screen.getByRole("combobox", { name: "Move OAK-7" }), { target: { value: "2" } });
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("button", { name: "Move issue" })).toBeDisabled();
  fireEvent.change(dialog.getByRole("textbox", { name: "Transition comment" }), { target: { value: "Signatures checked" } });
  fireEvent.click(dialog.getByRole("button", { name: "Move issue" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/agile/issues/7/move/", {
    column_id: 2, status: "in_review", transition_comment: "Signatures checked",
  }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});
