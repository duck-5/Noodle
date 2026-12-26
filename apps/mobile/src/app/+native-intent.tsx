export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (!path) return path;
  if (path.includes('oauth2redirect') || path.includes('oauth')) {
    return null;
  }
  return path;
}
