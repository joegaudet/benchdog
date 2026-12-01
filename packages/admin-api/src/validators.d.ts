// Types for the generated src/validators.js.
interface ValidateFunction {
  (data: unknown): boolean
  errors?: { instancePath: string; message?: string }[] | null
}
export declare const validateFlag: ValidateFunction
export declare const validateExpression: ValidateFunction
