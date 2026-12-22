import { fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as stateModule from "@/lib/schedule/state";
import { Route } from "@/routes/index";

vi.mock("@/lib/schedule/state", { spy: true });
vi.mock("sonner", () => ({
  toast: vi.fn(),
}));

describe("Index handleAdd deduplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Route, "useSearch").mockReturnValue({});
    vi.spyOn(Route, "useNavigate").mockReturnValue(vi.fn() as never);
  });

  it("does not run redundant preview resolveBlocks calls when adding a timed course", () => {
    const IndexPage = Route.options.component!;
    render(<IndexPage />);

    // Clear initial mount calls before testing handleAdd.
    vi.mocked(stateModule.resolveBlocks).mockClear();
    vi.mocked(stateModule.fittingPicks).mockClear();

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "MAT3007" } });
    // Clear calls triggered by searching so we only count handleAdd + resulting commit.
    vi.mocked(stateModule.resolveBlocks).mockClear();
    vi.mocked(stateModule.fittingPicks).mockClear();

    fireEvent.click(screen.getByRole("button", { name: "加入 MAT3007" }));

    // 1 call inside addByCode(prev, code) + 1 call on re-render for Index allBlocks (2 total,
    // down from 4+ when handleAdd ran addByCode twice and a preview resolveBlocks).
    expect(stateModule.resolveBlocks).toHaveBeenCalledTimes(2);
    expect(toast).not.toHaveBeenCalled();
  });

  it("shows the no-time toast without a preview resolveBlocks call for a course without meetings", () => {
    const IndexPage = Route.options.component!;
    render(<IndexPage />);

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "ACT3121" } });
    vi.mocked(stateModule.resolveBlocks).mockClear();

    fireEvent.click(screen.getByRole("button", { name: "加入 ACT3121" }));

    expect(stateModule.resolveBlocks).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledWith(
      "ACT3121 没有可用的上课时间",
      expect.objectContaining({
        description: expect.stringContaining("编辑时间段"),
      }),
    );
  });
});
