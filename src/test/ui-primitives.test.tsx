import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

describe("Button", () => {
  it("attaches ref to the underlying button element and handles clicks", () => {
    const ref = createRef<HTMLButtonElement>();
    const onClick = vi.fn();

    render(
      <Button ref={ref} variant="outline" size="sm" onClick={onClick}>
        Save
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Save" });
    expect(ref.current).toBe(button);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("attaches ref to the slotted child element when asChild is true", () => {
    let slottedNode: HTMLElement | null = null;
    const onClick = vi.fn((event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    });

    render(
      <Button
        asChild
        ref={(node) => {
          slottedNode = node;
        }}
      >
        <a href="#schedule" onClick={onClick}>
          Open schedule
        </a>
      </Button>,
    );

    const link = screen.getByRole("link", { name: "Open schedule" });
    expect(slottedNode).toBe(link);
    expect(slottedNode).toBeInstanceOf(HTMLAnchorElement);

    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("Input", () => {
  it("attaches ref to the underlying input element and handles user input", () => {
    const ref = createRef<HTMLInputElement>();
    const onChange = vi.fn();

    render(
      <Input
        ref={ref}
        type="search"
        aria-label="Course search"
        placeholder="Search courses"
        onChange={onChange}
      />,
    );

    const input = screen.getByRole("searchbox", { name: "Course search" });
    expect(ref.current).toBe(input);
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
    expect(input).toHaveAttribute("type", "search");

    fireEvent.change(input, { target: { value: "CSC3001" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue("CSC3001");
  });
});
