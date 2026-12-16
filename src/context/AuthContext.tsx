'use client';
import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signInWithPopup, GoogleAuthProvider, signOut, User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, serverTimestamp, Timestamp, collection, query, where } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  role: string;
  roles?: string[];
  isPro: boolean;
  subscriptionEnd?: Date | null;
  ecoleId?: string;
  groupeId?: string;
  photoURL?: string;
  plan?: string | null;
  planExpiresAt?: string | null;
  planCancelledAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  tier?: 'premium' | null;
  savedReferralCode?: string | null;
  phone?: string | null;
  phoneCountry?: string | null;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string, role: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  switchRole: (role: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function resolveSubscriptionEnd(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate();
  if (typeof value === 'string') { const d = new Date(value); return isNaN(d.getTime()) ? null : d; }
  if (typeof value === 'number') return new Date(value);
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser]       = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);

      // Annuler l'écoute précédente si elle existe
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      if (u) {
        // onSnapshot : mise à jour en temps réel (phone, isPro, etc.)
        unsubProfile = onSnapshot(doc(db, 'users', u.uid), (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            // Compte admin en attente de validation (ou refusé) : pas d'accès
            if (data.status === 'pending' || data.status === 'rejected') {
              setProfile(null);
              setLoading(false);
              signOut(auth).catch(() => {});
              return;
            }
            const subscriptionEnd = resolveSubscriptionEnd(data.subscriptionEnd);

            // Calculer isPro : tenir compte de planExpiresAt et cancelAtPeriodEnd
            let isPro = false;
            if (data.isPro) {
              if (data.planExpiresAt) {
                const expiresAt = new Date(data.planExpiresAt);
                isPro = expiresAt > new Date();
              } else {
                // Pas de planExpiresAt → utiliser l'ancienne logique subscriptionEnd
                isPro = subscriptionEnd ? subscriptionEnd > new Date() : data.isPro === true;
              }
            }

            setProfile({
              uid: u.uid,
              email: u.email || '',
              name: data.name || '',
              role: (Array.isArray(data.role) ? data.role[0] : data.role) || 'eleve',
              roles: Array.isArray(data.roles) ? data.roles : Array.isArray(data.role) ? data.role : [],
              isPro,
              subscriptionEnd,
              ecoleId: data.ecoleId || null,
              groupeId: data.groupeId || null,
              photoURL: data.photoURL || u.photoURL || null,
              plan: data.plan || null,
              planExpiresAt: data.planExpiresAt || null,
              planCancelledAt: data.planCancelledAt || null,
              cancelAtPeriodEnd: data.cancelAtPeriodEnd || false,
              tier: isPro && data.tier === 'premium' ? 'premium' : null,
              savedReferralCode: data.savedReferralCode || null,
              phone: data.phone || null,
              phoneCountry: data.phoneCountry || '+221',
            } as UserProfile);
          }
          setLoading(false);
        }, () => {
          setLoading(false);
        });
      } else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, []);

  // Co-admin d'une école (ecoles.coAdmins[]) : accès aux pages Admin comme dans l'app
  const [coAdmin, setCoAdmin] = useState(false);
  useEffect(() => {
    if (!user?.uid) { setCoAdmin(false); return; }
    return onSnapshot(query(collection(db, 'ecoles'), where('coAdmins', 'array-contains', user.uid)),
      s => setCoAdmin(!s.empty), () => setCoAdmin(false));
  }, [user?.uid]);
  const mergedProfile = useMemo(() => {
    if (!profile || !coAdmin) return profile;
    const roles = profile.roles && profile.roles.length ? profile.roles : [profile.role];
    if (roles.includes('admin')) return profile;
    return { ...profile, roles: [...roles, 'admin'] };
  }, [profile, coAdmin]);

  const signIn = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email, password);
  };

  const signUp = async (email: string, password: string, name: string, role: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await setDoc(doc(db, 'users', cred.user.uid), {
      name, email, role, roles: [role], isPro: false, createdAt: serverTimestamp(),
      // Un compte admin doit être validé par le SuperAdmin avant d'avoir des droits
      ...(role === 'admin' ? { status: 'pending' } : {}),
    });
  };

  const signInWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    const cred = await signInWithPopup(auth, provider);
    const snap = await getDoc(doc(db, 'users', cred.user.uid));
    if (!snap.exists()) {
      await setDoc(doc(db, 'users', cred.user.uid), {
        name: cred.user.displayName || '',
        email: cred.user.email || '',
        role: 'eleve',
        roles: ['eleve'],
        isPro: false,
        photoURL: cred.user.photoURL || '',
        createdAt: serverTimestamp(),
      });
    }
  };

  const logout = () => signOut(auth);

  // Switch active role locally (no Firestore write) — only allowed roles in profile.roles
  const switchRole = (newRole: string) => {
    if (!profile) return;
    const allowed = [...(mergedProfile?.roles || []), profile.role];
    if (!allowed.includes(newRole) && newRole !== profile.role) return;
    setProfile({ ...profile, role: newRole });
  };

  return (
    <AuthContext.Provider value={{ user, profile: mergedProfile, loading, signIn, signUp, signInWithGoogle, logout, switchRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
