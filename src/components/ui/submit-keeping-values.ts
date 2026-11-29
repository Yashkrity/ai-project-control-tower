import { startTransition, type FormEvent } from "react";

/**
 * `onSubmit` for forms using useActionState; keep `action={formAction}` too, for no-JS submits.
 *
 * React resets a form after its `action` completes, including when the action
 * returns a validation error. Selects and radios then revert to their first
 * rendered values while React state still shows the user's choice, so the next
 * submit silently sends old values. Dispatching the action ourselves skips that reset.
 */
export function submitKeepingValues(formAction: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  };
}
