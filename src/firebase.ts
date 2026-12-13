import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { LanguageCode, UserProfile } from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
  path: string | null,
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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

const VALID_LANGUAGES: LanguageCode[] = ['en', 'hi', 'te', 'kn'];

export async function syncFirebaseUserProfile(profile: UserProfile): Promise<void> {
  const current = auth.currentUser;
  if (!current || !current.emailVerified) return;

  const uid = current.uid;
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;

  const displayName = (profile.full_name || current.displayName || 'SahayakSHG User').trim().slice(0, 140);
  const preferredLanguage: LanguageCode = VALID_LANGUAGES.includes(profile.preferred_language)
    ? profile.preferred_language
    : 'en';
  const groupName = profile.group_name ? profile.group_name.trim().slice(0, 160) : undefined;
  const isProjectAdmin = (current.email || '').toLowerCase() === 'sonyvakode648@gmail.com';
  const safeRole =
    profile.role === 'customer'
      ? 'customer'
      : profile.role === 'leader' && isProjectAdmin
      ? 'leader'
      : 'member';

  const userRef = doc(db, 'users', uid);
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!userSnap.exists()) {
    // Non-admin self-registration rules permit only 'member' or 'customer' on client create
    // unless the authenticated email matches the project admin.
    const createPayload: Record<string, unknown> = {
      uid,
      displayName,
      role: safeRole,
      preferredLanguage,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (groupName) {
      createPayload.groupName = groupName;
    }
    try {
      await setDoc(userRef, createPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    const updatePayload: Record<string, unknown> = {
      displayName,
      preferredLanguage,
      updatedAt: serverTimestamp(),
    };
    if (groupName) {
      updatePayload.groupName = groupName;
    }
    try {
      await updateDoc(userRef, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  const email = (profile.email || current.email || '').trim().slice(0, 254);
  if (!email) return;

  const privateRef = doc(db, 'users', uid, 'private', 'info');
  let privateSnap;
  try {
    privateSnap = await getDoc(privateRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  const orgName = profile.organization_name ? profile.organization_name.trim().slice(0, 160) : undefined;

  if (!privateSnap.exists()) {
    const privCreate: Record<string, unknown> = {
      uid,
      email,
      updatedAt: serverTimestamp(),
    };
    if (orgName) {
      privCreate.organizationName = orgName;
    }
    try {
      await setDoc(privateRef, privCreate);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, privatePath);
    }
  } else {
    const privUpdate: Record<string, unknown> = {
      email,
      updatedAt: serverTimestamp(),
    };
    if (orgName) {
      privUpdate.organizationName = orgName;
    }
    try {
      await updateDoc(privateRef, privUpdate);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, privatePath);
    }
  }
}
