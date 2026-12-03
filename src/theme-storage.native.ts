import { getItemAsync, setItemAsync } from 'expo-secure-store';
export const readTheme = () => getItemAsync('appearance');
export const writeTheme = (value: string) => setItemAsync('appearance', value);
