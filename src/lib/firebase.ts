import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  linkWithPopup,
  reauthenticateWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const dbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = dbId ? getFirestore(app, dbId) : getFirestore(app);
export const auth = getAuth(app);

// Startup connection check required by Firebase integration pattern
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Google Calendar OAuth access token cached strictly in memory (never localStorage)
let cachedCalendarToken: string | null = null;

export function getCachedCalendarToken(): string | null {
  return cachedCalendarToken;
}

export function clearCachedCalendarToken(): void {
  cachedCalendarToken = null;
}

export async function loginWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    // Only cache if user happened to grant scopes; calendar connect explicitly requests calendar.events
    cachedCalendarToken = null;
  }
  return result.user;
}

export async function connectGoogleCalendarOAuth(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Vui lòng đăng nhập tài khoản Studio trước khi kết nối Google Calendar.');
  }

  const calProvider = new GoogleAuthProvider();
  calProvider.addScope('https://www.googleapis.com/auth/calendar.events');
  calProvider.setCustomParameters({ prompt: 'consent' });

  const hasGoogleProvider = user.providerData.some((p) => p.providerId === 'google.com');
  let result;
  try {
    result = hasGoogleProvider
      ? await reauthenticateWithPopup(user, calProvider)
      : await linkWithPopup(user, calProvider);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Bạn đã đóng cửa sổ cấp quyền Google Calendar.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Trình duyệt đã chặn cửa sổ pop-up. Vui lòng cho phép pop-up để kết nối Google Calendar.');
    }
    if (code === 'auth/credential-already-in-use') {
      throw new Error('Tài khoản Google này đã được liên kết với một Studio khác. Hãy dùng link nhanh hoặc file .ics.');
    }
    throw err;
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Không nhận được mã truy cập Google Calendar. Vui lòng thử lại.');
  }
  cachedCalendarToken = credential.accessToken;
  return credential.accessToken;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  studioName: string
): Promise<User> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (studioName.trim()) {
    await updateProfile(result.user, { displayName: studioName.trim() });
  }
  return result.user;
}

export async function logoutAccount(): Promise<void> {
  cachedCalendarToken = null;
  await signOut(auth);
}
