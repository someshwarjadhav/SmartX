import type * as React from "react";

const EDITABLE_INPUT =
  "input:not([disabled]):not([readonly]):not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])";

const FOCUSABLE =
  "input:not([disabled]):not([tabindex='-1']), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex='-1'])";

const visible = (el: HTMLElement): boolean =>
  !el.hasAttribute("hidden") && el.offsetParent !== null;

const focusables = (root: HTMLElement): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);

const lastEditableInput = (root: HTMLElement): HTMLInputElement | null => {
  const inputs = Array.from(
    root.querySelectorAll<HTMLInputElement>(EDITABLE_INPUT),
  );
  return inputs[inputs.length - 1] ?? null;
};

const nextFocusable = (
  root: HTMLElement,
  current: HTMLElement,
): HTMLElement | null => {
  const all = focusables(root);
  const anchor =
    current.getAttribute("role") === "radio"
      ? current.closest<HTMLElement>('[role="radiogroup"]')
      : current;
  const anchorIndex =
    anchor && anchor !== current
      ? all.indexOf(
          (() => {
            const radios = Array.from(
              anchor.querySelectorAll<HTMLElement>('[role="radio"]'),
            );
            return radios[radios.length - 1] ?? anchor;
          })(),
        )
      : all.indexOf(current);

  return all.slice(anchorIndex + 1)[0] ?? null;
};

/**
 * Enter moves to the next control. On the last editable input it runs the
 * form action instead, so the last input can save/show without a second key.
 */
export const handleEnterNavigation = (
  event: React.KeyboardEvent<HTMLElement>,
  submit: () => void,
): void => {
  if (
    event.key !== "Enter" ||
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return;

  const target = event.target as HTMLElement;
  const root = event.currentTarget;
  const isInput = target instanceof HTMLInputElement;
  const isSubmitButton =
    target instanceof HTMLButtonElement && target.type === "submit";
  const isCustomDropdown = target.hasAttribute("data-dd");
  const isRadio = target.getAttribute("role") === "radio";

  if (
    target instanceof HTMLTextAreaElement ||
    (isInput &&
      ["checkbox", "radio", "button", "submit", "hidden"].includes(
        target.type,
      )) ||
    (target instanceof HTMLButtonElement &&
      !isCustomDropdown &&
      !isRadio &&
      !isSubmitButton)
  )
    return;

  if (isSubmitButton) return;

  event.preventDefault();

  if (isInput && target === lastEditableInput(root)) {
    submit();
    return;
  }

  nextFocusable(root, target)?.focus();
};
