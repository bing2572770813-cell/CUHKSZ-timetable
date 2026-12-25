import { useId, type ReactNode } from "react";

import { StatusMessage } from "@/components/ui/status-message";
import { cn } from "@/lib/utils";

export interface FormFieldControlProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

export interface FormFieldProps {
  label: ReactNode;
  error?: string | null;
  hint?: ReactNode;
  className?: string;
  labelClassName?: string;
  errorClassName?: string;
  children: (controlProps: FormFieldControlProps) => ReactNode;
}

/**
 * Accessible form field primitive that binds `<label htmlFor>` exclusively to
 * its control via `useId()` and wires `aria-invalid` + `aria-describedby` to a
 * `role="alert"` error message when validation fails.
 */
export function FormField({
  label,
  error,
  hint,
  className,
  labelClassName,
  errorClassName,
  children,
}: FormFieldProps) {
  const inputId = useId();
  const errorId = useId();
  const hintId = useId();

  const describedByIds = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");

  const controlProps: FormFieldControlProps = {
    id: inputId,
    ...(error ? { "aria-invalid": true as const } : {}),
    ...(describedByIds ? { "aria-describedby": describedByIds } : {}),
  };

  return (
    <div className={cn("grid gap-1.5", className)}>
      <label
        htmlFor={inputId}
        className={cn("text-xs font-medium text-foreground", labelClassName)}
      >
        {label}
      </label>
      {children(controlProps)}
      {hint && (
        <p id={hintId} className="text-[11px] text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <StatusMessage
          variant="alert"
          id={errorId}
          className={cn("text-xs text-conflict", errorClassName)}
        >
          {error}
        </StatusMessage>
      )}
    </div>
  );
}
