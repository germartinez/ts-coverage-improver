/**
 * DI tokens for values that are not classes. Application ports get their own
 * tokens next to their interfaces as they are introduced.
 */
export const APP_CONFIG = Symbol('APP_CONFIG');
export const SQLITE = Symbol('SQLITE');
