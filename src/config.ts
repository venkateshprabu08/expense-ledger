const apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY;
const authDomain = process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN;
const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
const appId = process.env.EXPO_PUBLIC_FIREBASE_APP_ID;
export const googleClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
export const firebaseConfig = apiKey && authDomain && projectId && appId
  ? { apiKey, authDomain, projectId, appId }
  : null;
export const demo = process.env.EXPO_PUBLIC_DEMO_MODE === '1' && !firebaseConfig;
