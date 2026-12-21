export type ActionErrorCode =
  | "UNAUTHENTICATED" | "FORBIDDEN" | "VALIDATION" | "MODULE_DISABLED" | "LIMIT_REACHED"
  | "READ_ONLY" | "CONFLICT" | "NOT_FOUND" | "INTERNAL";

export type ActionFailure = {
  code: ActionErrorCode;
  messageKey: string;
  fieldErrors?: Record<string, string[]>;
};

export type ActionResult<O> = { ok: true; data: O } | { ok: false; error: ActionFailure };

/** Business error thrown by a handler; returned to the client as-is (no internals leaked). */
export class ActionError extends Error {
  constructor(
    public code: ActionErrorCode,
    public messageKey: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(`${code}: ${messageKey}`);
  }
}

export const DEFAULT_MESSAGE: Record<ActionErrorCode, string> = {
  UNAUTHENTICATED: "errors.unauthenticated",
  FORBIDDEN: "errors.forbidden",
  VALIDATION: "errors.validation",
  MODULE_DISABLED: "errors.moduleDisabled",
  LIMIT_REACHED: "errors.limitReached",
  READ_ONLY: "errors.readOnly",
  CONFLICT: "errors.conflict",
  NOT_FOUND: "errors.notFound",
  INTERNAL: "errors.generic",
};
