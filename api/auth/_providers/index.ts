import { googleProvider } from './google.js';
import { githubProvider } from './github.js';
import type { AuthProvider, OAuthProvider } from './types.js';

export type { OAuthProvider, ProviderProfile, AuthProvider } from './types.js';
export { SUPPORTED_PROVIDERS, isSupportedProvider } from './types.js';

const PROVIDERS: Record<AuthProvider, OAuthProvider> = {
  google: googleProvider,
  github: githubProvider,
};

/**
 * Resolve a provider by name. Throws if `name` isn't a supported value;
 * callers should validate via `isSupportedProvider` first.
 */
export function getProvider(name: AuthProvider): OAuthProvider {
  return PROVIDERS[name];
}
