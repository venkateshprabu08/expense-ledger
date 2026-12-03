import { getItemAsync, setItemAsync, deleteItemAsync } from 'expo-secure-store';
import { digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';
import type { Member } from './cloud.ts';

const keyFor = (scope: string) => digestStringAsync(CryptoDigestAlgorithm.SHA256, 'membership:' + scope);
export async function getMember(scope: string): Promise<Member | null> {
  const value = await getItemAsync(await keyFor(scope));
  return value ? JSON.parse(value) : null;
}
export async function setMember(scope: string, item: Member | null) {
  const key = await keyFor(scope);
  if (item) await setItemAsync(key, JSON.stringify(item));
  else await deleteItemAsync(key);
}
