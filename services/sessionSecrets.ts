/**
 * Ephemeral in-memory session credentials holder.
 * Never persists sensitive API keys or admin Bearer tokens to localStorage/sessionStorage.
 */

let inMemoryGeminiApiKey = '';
let inMemoryAdminToken = '';

export function getInMemoryGeminiApiKey(): string {
  return inMemoryGeminiApiKey;
}

export function setInMemoryGeminiApiKey(key: string): void {
  inMemoryGeminiApiKey = key.trim();
}

export function getInMemoryAdminToken(): string {
  return inMemoryAdminToken;
}

export function setInMemoryAdminToken(token: string): void {
  inMemoryAdminToken = token.trim();
}
