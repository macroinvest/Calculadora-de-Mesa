import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { UserAccountProfile, UserRole } from '../types';
import {
  DEFAULT_ONLY_LVL_ACTIVE,
  emailToGrantId,
  isBootstrappedAdminEmail,
  isValidId,
  isValidRole,
  normalizeEmail,
  resolveInitialRole,
  sanitizeDisplayName,
} from '../lib/access';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  userProfile: UserAccountProfile | null;
  role: UserRole;
  onlyLvlActive: boolean;
  authBusy: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updateOnlyLvlActive: (nextValue: boolean) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractFriendlyAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou a janela de login. Permita pop-ups para entrar com Google.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Sem conexão para autenticar agora. Verifique sua internet e tente novamente.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Domínio não autorizado no Firebase Auth. Verifique a configuração de autenticação.';
  }
  return 'Não foi possível entrar com sua conta Google agora. Tente novamente.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserAccountProfile | null>(null);
  const [onlyLvlActive, setOnlyLvlActive] = useState<boolean>(DEFAULT_ONLY_LVL_ACTIVE);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncSignedInUser = useCallback(async (fbUser: User) => {
    const email = normalizeEmail(fbUser.email || '');
    const displayName = sanitizeDisplayName(fbUser.displayName, email);

    // 1. Check if the admin pre-authorized a role for this verified email
    let grantRole: UserRole | null = null;
    if (fbUser.emailVerified && email) {
      const grantId = emailToGrantId(email);
      if (isValidId(grantId) && grantId.length >= 3) {
        const grantPath = `accessGrants/${grantId}`;
        try {
          const grantSnap = await getDoc(doc(db, 'accessGrants', grantId));
          if (grantSnap.exists()) {
            const data = grantSnap.data();
            if (isValidRole(data.role)) {
              grantRole = data.role;
            }
          }
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.GET, grantPath);
          } catch {
            // Non-fatal: continue with default role if grant lookup fails
          }
        }
      }
    }

    // 2. Load or create /users/{uid}
    const userPath = `users/${fbUser.uid}`;
    const userRef = doc(db, 'users', fbUser.uid);
    let resolvedProfile: UserAccountProfile = {
      uid: fbUser.uid,
      email,
      displayName,
      role: resolveInitialRole(email, grantRole),
    };

    try {
      const userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        if (fbUser.emailVerified && email) {
          const initialRole = resolveInitialRole(email, grantRole);
          const payload = {
            uid: fbUser.uid,
            email,
            displayName,
            role: initialRole,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          try {
            await setDoc(userRef, payload);
            resolvedProfile = {
              uid: fbUser.uid,
              email,
              displayName,
              role: initialRole,
            };
          } catch (writeErr) {
            handleFirestoreError(writeErr, OperationType.CREATE, userPath);
          }
        }
      } else {
        const data = userSnap.data();
        const storedRole: UserRole = isValidRole(data.role) ? data.role : 'geral';
        const storedDisplayName =
          typeof data.displayName === 'string' ? data.displayName : displayName;

        let targetRole: UserRole = storedRole;
        if (isBootstrappedAdminEmail(email) && storedRole !== 'admin') {
          targetRole = 'admin';
        } else if (grantRole && storedRole === 'geral' && grantRole !== 'geral') {
          targetRole = grantRole;
        }

        const shouldUpdateRole = targetRole !== storedRole;
        const shouldUpdateName = Boolean(displayName) && displayName !== storedDisplayName;

        if (fbUser.emailVerified && (shouldUpdateRole || shouldUpdateName)) {
          const patch: Record<string, unknown> = {
            updatedAt: serverTimestamp(),
          };
          if (shouldUpdateRole) {
            patch.role = targetRole;
          }
          if (shouldUpdateName) {
            patch.displayName = displayName;
          }
          try {
            await updateDoc(userRef, patch);
          } catch (updateErr) {
            handleFirestoreError(updateErr, OperationType.UPDATE, userPath);
          }
        }

        resolvedProfile = {
          uid: fbUser.uid,
          email: typeof data.email === 'string' ? data.email : email,
          displayName: shouldUpdateName ? displayName : storedDisplayName,
          role: targetRole,
        };
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.GET, userPath);
      } catch {
        // Fallback safely to least-privilege profile if Firestore is unreachable
        resolvedProfile = {
          uid: fbUser.uid,
          email,
          displayName,
          role: isBootstrappedAdminEmail(email) ? 'admin' : 'geral',
        };
      }
    }

    // 3. Load /appConfig/global (default onlyLvlActive = true)
    try {
      const configSnap = await getDoc(doc(db, 'appConfig', 'global'));
      if (configSnap.exists() && typeof configSnap.data().onlyLvlActive === 'boolean') {
        setOnlyLvlActive(configSnap.data().onlyLvlActive);
      } else {
        setOnlyLvlActive(DEFAULT_ONLY_LVL_ACTIVE);
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.GET, 'appConfig/global');
      } catch {
        setOnlyLvlActive(DEFAULT_ONLY_LVL_ACTIVE);
      }
    }

    setUserProfile(resolvedProfile);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      setFirebaseUser(fbUser);

      if (!fbUser) {
        setUserProfile(null);
        setOnlyLvlActive(DEFAULT_ONLY_LVL_ACTIVE);
        setAuthReady(true);
        return;
      }

      try {
        await syncSignedInUser(fbUser);
      } finally {
        if (active) {
          setAuthReady(true);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [syncSignedInUser]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthError(extractFriendlyAuthError(err));
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signOut(auth);
      setUserProfile(null);
      setOnlyLvlActive(DEFAULT_ONLY_LVL_ACTIVE);
    } catch {
      setAuthError('Não foi possível sair da conta agora. Tente novamente.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const updateOnlyLvlActive = useCallback(
    async (nextValue: boolean) => {
      if (!firebaseUser || userProfile?.role !== 'admin') {
        throw new Error('Apenas administradores podem alterar a visibilidade global das mesas.');
      }
      const configPath = 'appConfig/global';
      const configRef = doc(db, 'appConfig', 'global');
      try {
        const snap = await getDoc(configRef);
        if (snap.exists()) {
          await updateDoc(configRef, {
            onlyLvlActive: nextValue,
            updatedByUid: firebaseUser.uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(configRef, {
            configId: 'global',
            onlyLvlActive: nextValue,
            updatedByUid: firebaseUser.uid,
            updatedAt: serverTimestamp(),
          });
        }
        setOnlyLvlActive(nextValue);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, configPath);
      }
    },
    [firebaseUser, userProfile?.role],
  );

  const refreshProfile = useCallback(async () => {
    if (firebaseUser) {
      await syncSignedInUser(firebaseUser);
    }
  }, [firebaseUser, syncSignedInUser]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const role: UserRole = userProfile?.role ?? 'geral';

  const value = useMemo<AuthContextValue>(
    () => ({
      authReady,
      firebaseUser,
      userProfile,
      role,
      onlyLvlActive,
      authBusy,
      authError,
      clearAuthError,
      signInWithGoogle,
      signOutUser,
      updateOnlyLvlActive,
      refreshProfile,
    }),
    [
      authReady,
      firebaseUser,
      userProfile,
      role,
      onlyLvlActive,
      authBusy,
      authError,
      clearAuthError,
      signInWithGoogle,
      signOutUser,
      updateOnlyLvlActive,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
