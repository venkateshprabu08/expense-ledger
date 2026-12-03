export const readTheme = async () => localStorage.getItem('ledger-appearance');
export const writeTheme = async (value: string) => localStorage.setItem('ledger-appearance', value);
