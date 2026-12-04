'use client';
/**
 * École courante de l'admin (même logique que AdminContext de l'app mobile) :
 * écoles dont on est admin principal + écoles dont on est co-admin.
 * Expose aussi l'abonnement de l'admin principal (lecture seule si expiré).
 */
import { useEffect, useState, useCallback } from 'react';
import { collection, query, where, onSnapshot, doc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export interface Ecole { id: string; nom?: string; adminUid?: string; coAdmins?: string[]; [k: string]: unknown }

function toDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Timestamp) return v.toDate();
  if (typeof v === 'object' && v && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') return (v as { toDate: () => Date }).toDate();
  const d = new Date(v as string); return isNaN(d.getTime()) ? null : d;
}

const STORAGE_KEY = 'sd-admin-ecole';

export function useAdminSchool(uid: string | undefined | null) {
  const [ecoles, setEcoles] = useState<Ecole[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [subscriptionEnd, setSubscriptionEnd] = useState<Date | null>(null);

  useEffect(() => {
    if (!uid) return;
    let own: Ecole[] = [], co: Ecole[] = [];
    let gotOwn = false;
    const merge = () => {
      const seen = new Set<string>();
      const list = [...own, ...co].filter(e => (seen.has(e.id) ? false : (seen.add(e.id), true)));
      setEcoles(list);
      setCurrentId(prev => {
        let saved: string | null = null;
        try { saved = localStorage.getItem(STORAGE_KEY); } catch {}
        const pick = [prev, saved].find(id => id && list.some(e => e.id === id));
        return pick || list[0]?.id || null;
      });
      if (gotOwn) setLoading(false);
    };
    const u1 = onSnapshot(query(collection(db, 'ecoles'), where('adminUid', '==', uid)), s => {
      own = s.docs.map(d => ({ id: d.id, ...d.data() })); gotOwn = true; merge();
    }, () => { gotOwn = true; setLoading(false); });
    const u2 = onSnapshot(query(collection(db, 'ecoles'), where('coAdmins', 'array-contains', uid)), s => {
      co = s.docs.map(d => ({ id: d.id, ...d.data() })); merge();
    }, () => {});
    return () => { u1(); u2(); };
  }, [uid]);

  const ecole = ecoles.find(e => e.id === currentId) || null;

  useEffect(() => {
    const principal = ecole?.adminUid;
    if (!principal) { setSubscriptionEnd(null); return; }
    return onSnapshot(doc(db, 'users', principal), s => setSubscriptionEnd(toDate(s.data()?.subscriptionEnd)), () => {});
  }, [ecole?.adminUid]);

  const selectEcole = useCallback((id: string) => {
    setCurrentId(id);
    try { localStorage.setItem(STORAGE_KEY, id); } catch {}
  }, []);

  const expired = !!subscriptionEnd && subscriptionEnd.getTime() < Date.now();
  return { ecoles, ecole, selectEcole, loading, isPrincipal: !!ecole && ecole.adminUid === uid, expired, subscriptionEnd };
}

type RoleDoc = object;
export const rolesOf = (doc: RoleDoc): string[] => {
  const d = doc as { roles?: unknown; role?: unknown };
  const raw = Array.isArray(d.roles) ? d.roles : d.role ? (Array.isArray(d.role) ? d.role : [d.role]) : [];
  return (raw as unknown[]).map(r => String(r));
};
export const isEleve = (d: RoleDoc) =>
  rolesOf(d).some(r => ['eleve', 'Élève', 'elève', 'Eleve'].includes(r));
export const isProf = (d: RoleDoc) =>
  rolesOf(d).some(r => ['professeur', 'Professeur', 'prof'].includes(r));
export const genMatricule = (name: string) => {
  const initials = name.trim().split(/\s+/).map(w => w[0]?.toUpperCase() || '').join('').slice(0, 3);
  return initials + String(Math.floor(10000 + Math.random() * 90000));
};
