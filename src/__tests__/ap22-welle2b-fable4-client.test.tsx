/**
 * Fable review 4, client side: S3 (saving without leaving the field).
 * Synthetic data only; test names and messages never contain a value.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GuardedTextarea, LEAVE_WITH_REFUSED_MESSAGE } from "@/components/vorsorge/guarded-text";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/einstellungen", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

const PIN = "Tresor PIN 4711";

function field(onSave: (v: string) => void, value = "") {
  const view = render(<GuardedTextarea value={value} onSave={onSave} testId="f" />);
  return { view, el: screen.getByTestId("f") as HTMLTextAreaElement };
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
}

afterEach(() => {
  cleanup();
  setHidden(false);
  vi.restoreAllMocks();
});

describe("S3: a typed text is saved without leaving the field, only after the check", () => {
  it("saves when the page is hidden", () => {
    const onSave = vi.fn();
    const { el } = field(onSave);
    fireEvent.change(el, { target: { value: "Bitte Imam anrufen" } });
    expect(onSave).not.toHaveBeenCalled(); // no saving on every key
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(onSave).toHaveBeenCalledWith("Bitte Imam anrufen");
  });

  it("saves on pagehide and when the field goes away (navigation in the app), once", () => {
    const onSave = vi.fn();
    const a = field(onSave);
    fireEvent.change(a.el, { target: { value: "Text A" } });
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(onSave).toHaveBeenCalledWith("Text A");
    cleanup();
    const onSave2 = vi.fn();
    const b = field(onSave2);
    fireEvent.change(b.el, { target: { value: "Text B" } });
    b.view.unmount();
    expect(onSave2).toHaveBeenCalledTimes(1);
    expect(onSave2).toHaveBeenCalledWith("Text B");
  });

  it("beforeunload saves a harmless change and does not ask", () => {
    const onSave = vi.fn();
    const { el } = field(onSave);
    fireEvent.change(el, { target: { value: "Harmlos" } });
    const ev = new Event("beforeunload", { cancelable: true });
    act(() => void window.dispatchEvent(ev));
    expect(onSave).toHaveBeenCalledWith("Harmlos");
    expect(ev.defaultPrevented).toBe(false);
  });

  it("a refused change is never saved on leaving; the browser asks first, links in the app ask too", () => {
    const onSave = vi.fn();
    const { el, view } = field(onSave);
    const link = document.createElement("a");
    link.href = "/dashboard/andere-seite";
    document.body.appendChild(link);
    fireEvent.change(el, { target: { value: PIN } });
    fireEvent.blur(el);
    const ev = new Event("beforeunload", { cancelable: true });
    act(() => void window.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    act(() => void window.dispatchEvent(new Event("pagehide")));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(fireEvent.click(link)).toBe(false); // navigation stopped
    expect(confirm).toHaveBeenCalledWith(LEAVE_WITH_REFUSED_MESSAGE);
    view.unmount();
    expect(onSave).not.toHaveBeenCalled();
    link.remove();
  });
});
