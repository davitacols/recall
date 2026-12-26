import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import api from "../services/api";
import SprintManagement from "./SprintManagement";

jest.mock("../services/api", () => ({ get: jest.fn(), post: jest.fn() }));

const planning = { id: 7, name: "Pilot sprint", status: "planning", project_name: "Oakveri Dev" };
const projects = [{ id: 11, name: "Other project" }, { id: 37, name: "Oakveri Dev" }];

beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockImplementation(async (url) => ({
    data: url === "/api/agile/projects/" ? projects : url === "/api/agile/sprints/" ? [planning] : [],
  }));
  api.post.mockResolvedValue({ data: { id: 8 } });
});

function renderSprints() {
  return render(
    <MemoryRouter initialEntries={["/sprint-management"]}>
      <Routes>
        <Route path="/sprint-management" element={<SprintManagement />} />
        <Route path="/sprints/7" element={<h1>Pilot sprint detail</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

test("planned sprints appear in their tab and open the sprint detail route", async () => {
  renderSprints();
  await screen.findByRole("button", { name: /Pilot sprint/ });
  fireEvent.click(screen.getByRole("tab", { name: /Planned/ }));
  fireEvent.click(screen.getByRole("button", { name: /Pilot sprint/ }));
  expect(screen.getByRole("heading", { name: "Pilot sprint detail" })).toBeInTheDocument();
});

test("creation sends the selected project and date range", async () => {
  renderSprints();
  await screen.findByRole("button", { name: /Pilot sprint/ });
  fireEvent.click(screen.getByRole("button", { name: "New sprint" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
  fireEvent.change(dialog.getByLabelText(/Name/), { target: { value: "Next sprint" } });
  fireEvent.change(dialog.getByLabelText(/Project/), { target: { value: "37" } });
  fireEvent.change(dialog.getByLabelText(/Start date/), { target: { value: "2026-12-24" } });
  fireEvent.change(dialog.getByLabelText(/End date/), { target: { value: "2027-01-06" } });
  fireEvent.click(dialog.getByRole("button", { name: "Create" }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/agile/projects/37/sprints/", {
    name: "Next sprint", start_date: "2026-12-24", end_date: "2027-01-06", goal: "",
  }));
});

test("search and project filters narrow the list and can be cleared together", async () => {
  const otherSprint = { id: 10, name: "Release preparation", status: "active", project_id: 11, project_name: "Other project" };
  api.get.mockImplementation(async (url) => ({
    data: url === "/api/agile/projects/" ? projects : url === "/api/agile/sprints/"
      ? [{ ...planning, project_id: 37, completed_count: 4, issue_count: 7 }, otherSprint] : [],
  }));
  renderSprints();
  await screen.findByRole("button", { name: /Pilot sprint/ });
  expect(screen.getByText("4 of 7 done")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by project" }), { target: { value: "37" } });
  expect(screen.queryByRole("button", { name: /Release preparation/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search sprints" }), { target: { value: "missing" } });
  expect(screen.getByText("No matching sprints")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByRole("button", { name: /Pilot sprint/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Release preparation/ })).toBeInTheDocument();
});
