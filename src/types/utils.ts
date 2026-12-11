// @ts-nocheck
/**
 * Utility type definitions
 */

/**
 * Deep partial type - makes all nested properties optional
 */
export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object
    ? DeepPartial<T[P]>
    : T[P];
};

/**
 * Deep readonly type - makes all nested properties readonly
 */
export type DeepReadonly<T> = {
  readonly [P in keyof T]: T[P] extends object
    ? DeepReadonly<T[P]>
    : T[P];
};

/**
 * Deep required type - makes all nested properties required
 */
export type DeepRequired<T> = {
  [P in keyof T]-?: T[P] extends object
    ? DeepRequired<T[P]>
    : T[P];
};

/**
 * Make specific keys optional
 */
export type PartialBy<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/**
 * Make specific keys required
 */
export type RequiredBy<T, K extends keyof T> = Omit<T, K> & Required<Pick<T, K>>;

/**
 * Promise value type
 */
export type PromiseValue<T> = T extends Promise<infer U> ? U : T;

/**
 * Async function return type
 */
export type AsyncReturnType<T extends (...args: unknown[]) => unknown> =
  PromiseValue<ReturnType<T>>;

/**
 * Array element type
 */
export type ArrayElement<T> = T extends (infer U)[] ? U : never;

/**
 * Function parameters type
 */
export type Parameters<T> = T extends (...args: infer P) => unknown ? P : never;

/**
 * Constructor parameters type
 */
export type ConstructorParameters<T> = T extends new (...args: infer P) => unknown ? P : never;

/**
 * Instance type of a class
 */
export type InstanceType<T> = T extends new (...args: unknown[]) => infer R ? R : never;

/**
 * Omit multiple keys from type
 */
export type OmitMultiple<T, K extends keyof T> = Omit<T, K>;

/**
 * Pick multiple keys from type
 */
export type PickMultiple<T, K extends keyof T> = Pick<T, K>;

/**
 * String literal union type
 */
export type StringLiteralUnion<T> = T | (string & {});

/**
 * Nullable type
 */
export type Nullable<T> = T | null;

/**
 * Optional type (undefined)
 */
export type Optional<T> = T | undefined;

/**
 * Nullish type (null or undefined)
 */
export type Nullish = null | undefined;

/**
 * Non-nullable type
 */
export type NonNullable<T> = T extends null | undefined ? never : T;

/**
 * Tuple type
 */
export type Tuple<T, N extends number> = N extends N
  ? number extends N
    ? T[]
    : _TupleOf<T, N, []>
  : never;

type _TupleOf<T, N extends number, R extends unknown[]> = R['length'] extends N
  ? R
  : _TupleOf<T, N, [...R, T]>;

/**
 * Value type (extract value type from object)
 */
export type ValueType<T> = T[keyof T];

/**
 * Readonly keys of type
 */
export type ReadonlyKeys<T> = {
  [K in keyof T]-?: Readonly<T[K]> extends never
    ? never
    : (<U>() => U extends { [P in K]: T[P] } ? 1 : 2) extends (<U>() => U extends { -readonly [P in K]: T[P] } ? 1 : 2)
    ? K
    : never;
}[keyof T];

/**
 * Writable keys of type
 */
export type WritableKeys<T> = {
  [K in keyof T]-?: Readonly<T[K]> extends never
    ? never
    : (<U>() => U extends { [P in K]: T[P] } ? 1 : 2) extends (<U>() => U extends { -readonly [P in K]: T[P] } ? 1 : 2)
    ? never
    : K;
}[keyof T];

/**
 * Make specific keys readonly
 */
export type ReadonlyBy<T, K extends keyof T> = Omit<T, K> & {
  readonly [P in K]: T[P];
};

/**
 * Make specific keys writable
 */
export type WritableBy<T, K extends keyof T> = Omit<T, K> & {
  -readonly [P in K]: T[P];
};

/**
 * Union to intersection type
 */
export type UnionToIntersection<U> = (U extends unknown
  ? (k: U) => void
  : never) extends (k: infer I) => void
  ? I
  : never;

/**
 * Last element of tuple
 */
export type Last<T extends readonly unknown[]> = T extends [...unknown[], infer L]
  ? L
  : never;

/**
 * First element of tuple
 */
export type First<T extends readonly unknown[]> = T extends [infer F, ...unknown[]]
  ? F
  : never;

/**
 * Tail of tuple
 */
export type Tail<T extends readonly unknown[]> = T extends [unknown, ...infer R]
  ? R
  : never;

/**
 * Exclude null and undefined from type
 */
export type NonNullish<T> = T extends Nullish ? never : T;

/**
 * Extract promise type
 */
export type UnwrapPromise<T> = T extends Promise<infer U> ? U : T;

/**
 * Make all properties nullable recursively
 */
export type DeepNullable<T> = {
  [P in keyof T]: T[P] extends object
    ? DeepNullable<T[P]>
    : T[P] | null;
};

/**
 * Type guard for defined values
 */
export function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

/**
 * Type guard for non-null values
 */
export function isNotNull<T>(value: T | null): value is T {
  return value !== null;
}

/**
 * Type guard for non-undefined values
 */
export function isNotUndefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/**
 * Type guard for non-nullish values
 */
export function isNotNullish<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

/**
 * Assert never (for exhaustive checks)
 */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${value}`);
}

/**
 * Type-safe enum-like object
 */
export type EnumObject<T extends string> = {
  [K in T]: K;
};

/**
 * Create enum-like object
 */
export function createEnum<T extends string>(values: T[]): EnumObject<T> {
  return values.reduce((acc, value) => {
    acc[value] = value;
    return acc;
  }, {} as EnumObject<T>);
}

/**
 * Typed event emitter
 */
export interface TypedEventEmitter<T> {
  on<K extends keyof T>(event: K, listener: (payload: T[K]) => void): void;
  off<K extends keyof T>(event: K, listener: (payload: T[K]) => void): void;
  emit<K extends keyof T>(event: K, payload: T[K]): void;
  once<K extends keyof T>(event: K, listener: (payload: T[K]) => void): void;
}

/**
 * Comparable type
 */
export type Comparable = string | number | Date | boolean;

/**
 * Order direction
 */
export type OrderDirection = 'asc' | 'desc';

/**
 * Pagination options
 */
export interface PaginationOptions {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  order?: OrderDirection;
}

/**
 * Paginated result
 */
export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/**
 * ID type wrapper
 */
export type ID<T> = string & { readonly __brand: T };

/**
 * Create typed ID
 */
export function createID<T>(value: string): ID<T> {
  return value as ID<T>;
}

/**
 * Omit type from union
 */
export type UnionOmit<T, K extends keyof T> = T extends unknown
  ? Omit<T, K>
  : never;

/**
 * Extract return type of async function
 */
export type AsyncFunctionReturnType<T extends (...args: unknown[]) => unknown> =
  T extends (...args: unknown[]) => Promise<infer R>
    ? R
    : T extends (...args: unknown[]) => infer R
    ? R
    : never;
