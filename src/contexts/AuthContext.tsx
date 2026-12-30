import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  isFirestoreOfflineError,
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

  const syncSeqRef = useRef(0);

  const syncSignedInUser = useCallback(async (fbUser: User) => {
    const syncSeq = ++syncSeqRef.current;
    const isStale = () => syncSeq !== syncSeqRef.current;
    const email = normalizeEmail(fbUser.email || '');
    const displayName = sanitizeDisplayName(fbUser.displayName, email);

    const grantId = emailToGrantId(email);
    const shouldLookupGrant = fbUser.emailVerified && Boolean(email) && isValidId(grantId) && grantId.length >= 3;
    const grantPath = `accessGrants/${grantId}`;
    const userPath = `users/${fbUser.uid}`;
    const userRef = doc(db, 'users', fbUser.uid);
    const configPath = 'appConfig/global';

    // Run independent reads in parallel so offline fallbacks fail once instead of sequentially
    const [grantRes, userRes, configRes] = await Promise.allSettled([
      shouldLookupGrant ? getDoc(doc(db, 'accessGrants', grantId)) : Promise.resolve(null),
      getDoc(userRef),
      getDoc(doc(db, 'appConfig', 'global')),
    ]);

    if (isStale()) return;

    let sawOffline = false;
    const reportReadError = (err: unknown, path: string) => {
      if (isFirestoreOfflineError(err)) {
        sawOffline = true;
        return;
      }
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch {
        // Non-fatal fallback for initial profile sync
      }
    };

    // 1. Pre-authorized role from accessGrants/{grantId}
    let grantRole: UserRole | null = null;
    if (grantRes.status === 'fulfilled') {
      const grantSnap = grantRes.value;
      if (grantSnap && grantSnap.exists()) {
        const data = grantSnap.data();
        if (isValidRole(data.role)) {
          grantRole = data.role;
        }
      }
    } else {
      reportReadError(grantRes.reason, grantPath);
    }

    // 2. Load or create /users/{uid}
    let resolvedProfile: UserAccountProfile = {
      uid: fbUser.uid,
      email,
      displayName,
      role: resolveInitialRole(email, grantRole),
    };

    if (userRes.status === 'fulfilled') {
      const userSnap = userRes.value;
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
            if (isFirestoreOfflineError(writeErr)) {
              sawOffline = true;
            } else {
              try {
                handleFirestoreError(writeErr, OperationType.CREATE, userPath);
              } catch {
                // Keep resolved fallback profile
              }
            }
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
            if (isFirestoreOfflineError(updateErr)) {
              sawOffline = true;
            } else {
              try {
                handleFirestoreError(updateErr, OperationType.UPDATE, userPath);
              } catch {
                // Keep resolved profile
              }
            }
          }
        }

        resolvedProfile = {
          uid: fbUser.uid,
          email: typeof data.email === 'string' ? data.email : email,
          displayName: shouldUpdateName ? displayName : storedDisplayName,
          role: targetRole,
        };
      }
    } else {
      reportReadError(userRes.reason, userPath);
      resolvedProfile = {
        uid: fbUser.uid,
        email,
        displayName,
        role: isBootstrappedAdminEmail(email) ? 'admin' : 'geral',
      };
    }

    if (isStale()) return;

    // 3. /appConfig/global (default onlyLvlActive = true)
    if (configRes.status === 'fulfilled') {
      const configSnap = configRes.value;
      if (configSnap.exists() && typeof configSnap.data().onlyLvlActive === 'boolean') {
        setOnlyLvlActive(configSnap.data().onlyLvlActive);
      } else {
        setOnlyLvlActive(DEFAULT_ONLY_LVL_ACTIVE);
      }
    } else {
      reportReadError(configRes.reason, configPath);
      setOnlyLvlActive(DEFAULT_ONLY_LVL_ACTIVE);
    }

    if (sawOffline) {
      console.warn(
        'Cloud Firestore temporariamente inacessível. Perfil carregado com fallback local até reconectar.',
      );
    }

    setUserProfile(resolvedProfile);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      setFirebaseUser(fbUser);

      if (!fbUser) {
        syncSeqRef.current += 1;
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

  useEffect(() => {
    if (!firebaseUser) return;
    const handleOnline = () => {
      void syncSignedInUser(firebaseUser);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [firebaseUser, syncSignedInUser]);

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
        if (isFirestoreOfflineError(err)) {
          throw err;
        }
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
