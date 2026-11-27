const TYPESCRIPT_SOURCE = /\.(c|m)?tsx?$/;
const DECLARATION = /\.d\.(c|m)?ts$/;
const TEST = /\.(test|spec)\.[^/]+$/;

export function isCoverable(path: string): boolean {
  return TYPESCRIPT_SOURCE.test(path) && !DECLARATION.test(path) && !TEST.test(path);
}
