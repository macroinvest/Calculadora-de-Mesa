import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { AccessGrantRecord, UserAccountProfile, UserRole } from '../types';
import {
  emailToGrantId,
  getRoleDescription,
  getRoleLabel,
  isBootstrappedAdminEmail,
  isValidRole,
  validateAccessGrantInput,
} from '../lib/access';
import {
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';

interface UsersAdminViewProps {
  totalPlansCount: number;
  lvlPlansCount: number;
  onNotify: (message: string) => void;
}

const ROLE_OPTIONS: UserRole[] = ['admin', 'especial', 'geral'];

export function UsersAdminView({
  totalPlansCount,
  lvlPlansCount,
  onNotify,
}: UsersAdminViewProps) {
  const { firebaseUser, onlyLvlActive, updateOnlyLvlActive } = useAuth();

  const [users, setUsers] = useState<UserAccountProfile[]>([]);
  const [grants, setGrants] = useState<AccessGrantRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [grantEmail, setGrantEmail] = useState('');
  const [grantRole, setGrantRole] = useState<UserRole>('especial');
  const [grantNote, setGrantNote] = useState('');
  const [grantError, setGrantError] = useState<string | null>(null);
  const [savingGrant, setSavingGrant] = useState(false);

  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [deletingGrantId, setDeletingGrantId] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [usersSnap, grantsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'accessGrants'), limit(100))),
      ]);

      const loadedUsers: UserAccountProfile[] = usersSnap.docs
        .map((snap) => {
          const data = snap.data();
          return {
            uid: typeof data.uid === 'string' ? data.uid : snap.id,
            email: typeof data.email === 'string' ? data.email : '',
            displayName: typeof data.displayName === 'string' ? data.displayName : '',
            role: isValidRole(data.role) ? data.role : 'geral',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        })
        .sort((a, b) => a.email.localeCompare(b.email));

      const loadedGrants: AccessGrantRecord[] = grantsSnap.docs
        .map((snap) => {
          const data = snap.data();
          return {
            grantId: typeof data.grantId === 'string' ? data.grantId : snap.id,
            email: typeof data.email === 'string' ? data.email : '',
            role: isValidRole(data.role) ? data.role : 'geral',
            note: typeof data.note === 'string' ? data.note : '',
            createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : '',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        })
        .sort((a, b) => a.email.localeCompare(b.email));

      setUsers(loadedUsers);
      setGrants(loadedGrants);
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        setLoadError('Sem conexão com o banco de dados no momento. Tente atualizar em instantes.');
      } else {
        try {
          handleFirestoreError(err, OperationType.LIST, 'users,accessGrants');
        } catch {
          setLoadError('Não foi possível carregar usuários e permissões. Tente atualizar novamente.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const handleToggleOnlyLvl = async (nextOnlyLvl: boolean) => {
    if (nextOnlyLvl === onlyLvlActive || savingConfig) return;
    setSavingConfig(true);
    try {
      await updateOnlyLvlActive(nextOnlyLvl);
      onNotify(
        nextOnlyLvl
          ? 'Catálogo configurado para exibir apenas a mesa LVL.'
          : 'Todas as mesas do catálogo liberadas para Administrador e Perfil específico.',
      );
    } catch (err) {
      onNotify(
        isFirestoreOfflineError(err)
          ? 'Sem conexão com o banco de dados no momento. Tente novamente em instantes.'
          : 'Não foi possível atualizar a configuração de mesas agora.',
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setGrantError(null);

    const check = validateAccessGrantInput(grantEmail, grantRole, grantNote);
    if (!check.ok || !check.normalizedEmail || !check.grantId) {
      setGrantError(check.error || 'Verifique os dados informados.');
      return;
    }

    setSavingGrant(true);
    const grantPath = `accessGrants/${check.grantId}`;
    const grantRef = doc(db, 'accessGrants', check.grantId);

    try {
      const existingGrant = await getDoc(grantRef);
      if (existingGrant.exists()) {
        await updateDoc(grantRef, {
          role: grantRole,
          note: check.note || '',
          updatedAt: serverTimestamp(),
        });
      } else {
        const payload: Record<string, unknown> = {
          grantId: check.grantId,
          email: check.normalizedEmail,
          role: grantRole,
          createdByUid: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (check.note) {
          payload.note = check.note;
        }
        await setDoc(grantRef, payload);
      }

      // If the user has already signed in before, sync their /users/{uid} role immediately
      const existingUser = users.find((u) => u.email.toLowerCase() === check.normalizedEmail);
      if (existingUser && existingUser.uid !== firebaseUser.uid && existingUser.role !== grantRole) {
        const userRef = doc(db, 'users', existingUser.uid);
        await updateDoc(userRef, {
          role: grantRole,
          updatedAt: serverTimestamp(),
        });
      }

      setGrantEmail('');
      setGrantNote('');
      onNotify(`Acesso "${getRoleLabel(grantRole)}" salvo para ${check.normalizedEmail}.`);
      await loadDirectory();
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        setGrantError('Sem conexão com o banco de dados no momento. Tente novamente em instantes.');
      } else {
        try {
          handleFirestoreError(err, OperationType.WRITE, grantPath);
        } catch {
          setGrantError('Não foi possível salvar a permissão. Verifique sua conexão e tente novamente.');
        }
      }
    } finally {
      setSavingGrant(false);
    }
  };

  const handleDeleteGrant = async (grant: AccessGrantRecord) => {
    setDeletingGrantId(grant.grantId);
    const grantPath = `accessGrants/${grant.grantId}`;
    try {
      await deleteDoc(doc(db, 'accessGrants', grant.grantId));
      setGrants((prev) => prev.filter((g) => g.grantId !== grant.grantId));
      onNotify(`Pré-autorização de ${grant.email} removida.`);
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        onNotify('Sem conexão com o banco de dados no momento. Tente novamente em instantes.');
      } else {
        try {
          handleFirestoreError(err, OperationType.DELETE, grantPath);
        } catch {
          onNotify('Não foi possível remover a pré-autorização agora.');
        }
      }
    } finally {
      setDeletingGrantId(null);
    }
  };

  const handleChangeUserRole = async (target: UserAccountProfile, nextRole: UserRole) => {
    if (target.role === nextRole) return;
    if (firebaseUser && target.uid === firebaseUser.uid) {
      onNotify('Você não pode alterar o próprio perfil de administrador.');
      return;
    }
    if (isBootstrappedAdminEmail(target.email) && nextRole !== 'admin') {
      onNotify('O administrador principal não pode ser rebaixado.');
      return;
    }

    setUpdatingUid(target.uid);
    const userPath = `users/${target.uid}`;
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });

      // Keep matching accessGrant in sync if one exists
      const grantId = emailToGrantId(target.email);
      const matchingGrant = grants.find((g) => g.grantId === grantId);
      if (matchingGrant) {
        await updateDoc(doc(db, 'accessGrants', grantId), {
          role: nextRole,
          updatedAt: serverTimestamp(),
        });
      }

      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, role: nextRole } : u)),
      );
      if (matchingGrant) {
        setGrants((prev) =>
          prev.map((g) => (g.grantId === grantId ? { ...g, role: nextRole } : g)),
        );
      }
      onNotify(`Perfil de ${target.email} atualizado para ${getRoleLabel(nextRole)}.`);
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        onNotify('Sem conexão com o banco de dados no momento. Tente novamente em instantes.');
      } else {
        try {
          handleFirestoreError(err, OperationType.UPDATE, userPath);
        } catch {
          onNotify('Não foi possível atualizar o perfil deste usuário.');
        }
      }
    } finally {
      setUpdatingUid(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Gestão de usuários e acessos
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Controle quem acessa Mesa Ideal, Comparar Mesas, Regulamentos e Catálogo e defina a visibilidade das mesas.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDirectory()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Atualizar lista
        </button>
      </section>

      {/* Role Summary Matrix */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {ROLE_OPTIONS.map((r) => (
          <div
            key={r}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {getRoleLabel(r)}
              </span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {users.filter((u) => u.role === r).length} usuário(s)
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {getRoleDescription(r)}
            </p>
          </div>
        ))}
      </section>

      {/* Global LVL Visibility Toggle */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Mesas ativas no momento
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
              {onlyLvlActive
                ? `Modo atual: exibindo apenas a LVL Trading (${lvlPlansCount} planos) nas abas Mesa Ideal e Gestão. Na aba Comparar Mesas todas as mesas (${totalPlansCount} planos) permanecem disponíveis para comparação.`
                : `Modo expandido: todas as mesas (${totalPlansCount} planos) estão visíveis para Administrador e Perfil específico em todas as abas. O Perfil geral continua restrito exclusivamente à Gestão com a LVL.`}
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-950 shrink-0">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleToggleOnlyLvl(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                onlyLvlActive
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Apenas LVL ({lvlPlansCount})
            </button>
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleToggleOnlyLvl(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !onlyLvlActive
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Todas as mesas ({totalPlansCount})
            </button>
          </div>
        </div>
      </section>

      {/* Pre-authorize by email */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Pré-autorizar usuário por e-mail
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Libere um e-mail Google como Administrador ou Perfil específico antes mesmo do primeiro acesso. Se a conta já existir, o perfil é atualizado na hora.
          </p>
        </div>

        <form onSubmit={(e) => void handleSaveGrant(e)} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <label className="block md:col-span-4">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              E-mail Google
            </span>
            <input
              type="email"
              required
              value={grantEmail}
              onChange={(e) => setGrantEmail(e.target.value)}
              placeholder="nome@gmail.com"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </label>

          <label className="block md:col-span-3">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Perfil</span>
            <select
              value={grantRole}
              onChange={(e) => setGrantRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="especial">Perfil específico</option>
              <option value="admin">Administrador</option>
              <option value="geral">Perfil geral</option>
            </select>
          </label>

          <label className="block md:col-span-3">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              Observação (opcional)
            </span>
            <input
              type="text"
              maxLength={200}
              value={grantNote}
              onChange={(e) => setGrantNote(e.target.value)}
              placeholder="Ex.: Equipe / Mentoria"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </label>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={savingGrant}
              className="w-full px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-60"
            >
              {savingGrant ? 'Salvando...' : 'Salvar acesso'}
            </button>
          </div>
        </form>

        {grantError && (
          <p className="text-xs text-red-700 dark:text-red-400">{grantError}</p>
        )}

        {grants.length > 0 && (
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2.5">
              E-mails pré-autorizados ({grants.length})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {grants.map((g) => (
                <div
                  key={g.grantId}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {g.email}
                    </div>
                    {g.note && (
                      <div className="text-xs text-slate-500 dark:text-slate-400">{g.note}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-medium px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      {getRoleLabel(g.role)}
                    </span>
                    <button
                      type="button"
                      disabled={deletingGrantId === g.grantId}
                      onClick={() => void handleDeleteGrant(g)}
                      aria-label={`Remover pré-autorização de ${g.email}`}
                      className="p-1.5 rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Registered Users Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Usuários cadastrados ({users.length})
            </h2>
          </div>
        </div>

        {loadError ? (
          <div className="p-6 text-sm text-red-700 dark:text-red-400">{loadError}</div>
        ) : loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            Carregando usuários...
          </div>
        ) : users.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            Nenhum usuário cadastrado ainda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5 font-semibold">Usuário</th>
                  <th className="py-3 px-5 font-semibold">E-mail</th>
                  <th className="py-3 px-5 font-semibold text-right">Perfil de acesso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {users.map((u) => {
                  const isSelf = firebaseUser?.uid === u.uid;
                  const isPrimaryAdmin = isBootstrappedAdminEmail(u.email);
                  const locked = isSelf || isPrimaryAdmin;
                  return (
                    <tr key={u.uid}>
                      <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                        {u.displayName || 'Sem nome'}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-teal-700 dark:text-teal-400">
                            (Você)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-slate-600 dark:text-slate-300 font-mono text-xs">
                        {u.email}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <select
                          aria-label={`Alterar perfil de ${u.email}`}
                          value={u.role}
                          disabled={locked || updatingUid === u.uid}
                          onChange={(e) =>
                            void handleChangeUserRole(u, e.target.value as UserRole)
                          }
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        >
                          <option value="admin">Administrador</option>
                          <option value="especial">Perfil específico</option>
                          <option value="geral">Perfil geral</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
