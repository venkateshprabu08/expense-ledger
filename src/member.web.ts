import type { Member } from './cloud.ts';

export async function getMember(scope: string): Promise<Member | null> {
  const value = localStorage.getItem('ledger-member:' + scope);
  return value ? JSON.parse(value) : null;
}
export async function setMember(scope: string, item: Member | null) {
  const key = 'ledger-member:' + scope;
  if (item) localStorage.setItem(key, JSON.stringify(item));
  else localStorage.removeItem(key);
}
