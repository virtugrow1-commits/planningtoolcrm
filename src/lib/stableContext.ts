import { createContext, type Context } from 'react';

/**
 * createContext dat een hot reload van de dev-server overleeft: zonder dit maakt
 * een herladen contextbestand een nieuw contextobject aan terwijl de gemounte
 * provider nog het oude gebruikt ("must be used within Provider").
 * In de live app is dit gewoon createContext.
 */
export function createStableContext<T>(key: string, defaultValue: T): Context<T> {
  if (!import.meta.hot) return createContext(defaultValue);
  const store = ((globalThis as any).__stableContexts ??= {}) as Record<string, Context<any>>;
  return (store[key] ??= createContext(defaultValue));
}
