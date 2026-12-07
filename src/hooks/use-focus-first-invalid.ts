"use client";

import { useEffect, type RefObject } from "react";
import type { FormState } from "@/types/form";

/**
 * After a failed submission, move focus to the first invalid field, or to the
 * form-level alert, so keyboard and screen-reader users land on the problem.
 */
export function useFocusFirstInvalid(formRef: RefObject<HTMLFormElement | null>, state: FormState) {
  useEffect(() => {
    const form = formRef.current;
    if (!form || state.ok) return;
    if (!state.fieldErrors && !state.message) return;

    const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (invalid) {
      invalid.focus();
      return;
    }
    form.querySelector<HTMLElement>('[role="alert"]')?.focus();
  }, [formRef, state]);
}
