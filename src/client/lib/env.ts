/** Mock fixtures are opt-in (`VITE_USE_MOCK=true`); every default build talks to the real API (F2). */
export const USE_MOCK: boolean = import.meta.env.VITE_USE_MOCK === 'true';
