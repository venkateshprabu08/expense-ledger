import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { firebaseConfig } from './config.ts';
import { configureAuth } from './auth';

const app = firebaseConfig ? initializeApp(firebaseConfig) : null;
export const cloud = app ? { auth: configureAuth(app), db: getFirestore(app) } : null;
export { WORKSPACE } from './domain.ts';
export type Member = { id: string; name: string; role: 'owner' | 'member' };
