import { browserPopupRedirectResolver, initializeAuth, indexedDBLocalPersistence, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import type { FirebaseApp } from 'firebase/app';

export function configureAuth(app: FirebaseApp) {
  return initializeAuth(app, {
    persistence: indexedDBLocalPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
}
export async function googleSignIn(auth: ReturnType<typeof configureAuth>) {
  await signInWithPopup(auth, new GoogleAuthProvider());
}
