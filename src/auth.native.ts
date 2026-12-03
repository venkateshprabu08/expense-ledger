import { initializeAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import type { FirebaseApp } from 'firebase/app';
import { GoogleOneTapSignIn, isSuccessResponse } from 'react-native-nitro-google-signin';
import { getItemAsync, setItemAsync, deleteItemAsync } from 'expo-secure-store';
import { digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';
import { googleClientId } from './config.ts';

export function configureAuth(app: FirebaseApp) {
  return initializeAuth(app, {
    persistence: class {
      static type = 'LOCAL' as const;
      readonly type = 'LOCAL';
      _isAvailable() { return Promise.resolve(true); }
      async _set(key: string, value: unknown) { await setItemAsync(await this.key(key), JSON.stringify(value)); }
      async _get(key: string) {
        const value = await getItemAsync(await this.key(key));
        return value === null ? null : JSON.parse(value);
      }
      async _remove(key: string) { await deleteItemAsync(await this.key(key)); }
      _addListener() {}
      _removeListener() {}
      private key(key: string) { return digestStringAsync(CryptoDigestAlgorithm.SHA256, key); }
    },
  });
}

export async function googleSignIn(auth: ReturnType<typeof configureAuth>) {
  if (!googleClientId) throw new Error('The Android Google client is missing.');
  GoogleOneTapSignIn.configure({ webClientId: googleClientId });
  await GoogleOneTapSignIn.checkPlayServices();
  const result = await GoogleOneTapSignIn.presentExplicitSignIn();
  if (!isSuccessResponse(result)) return;
  const token = result.data.idToken;
  if (!token) throw new Error('Google did not return a sign-in token.');
  await signInWithCredential(auth, GoogleAuthProvider.credential(token));
}
