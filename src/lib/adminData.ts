'use client';
import { useEffect, useState } from 'react';
import { collection, query, where, onSnapshot, type DocumentData } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { isProf } from '@/lib/adminSchool';

export type Row = { id: string } & DocumentData;

/** Fusionne plusieurs requêtes Firestore en temps réel (dédoublonnées par id). */
export function useMergedQueries(keys: (string | null)[], build: () => ReturnType<typeof query>[]) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const depKey = keys.join('|');
  useEffect(() => {
    if (keys.some(k => k === null)) { setLoading(false); return; }
    const qs = build();
    const parts: Row[][] = qs.map(() => []);
    let pending = qs.length;
    const rebuild = () => {
      const m = new Map<string, Row>();
      parts.flat().forEach(r => m.set(r.id, r));
      setRows([...m.values()]);
    };
    const unsubs = qs.map((q, i) => onSnapshot(q, s => {
      parts[i] = s.docs.map(d => ({ id: d.id, ...(d.data() as DocumentData) }));
      rebuild();
      if (pending > 0) { pending--; if (pending === 0) setLoading(false); }
    }, () => { if (pending > 0) { pending--; if (pending === 0) setLoading(false); } }));
    return () => unsubs.forEach(u => u());
  }, [depKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows, loading };
}

/** Professeurs de l'admin (comme l'app : adminUids[] ou adminUid), filtrés sur l'école. */
export function useProfs(uid: string, ecoleId?: string | null) {
  const { rows, loading } = useMergedQueries([uid || null, ecoleId ?? ''], () => {
    const qs = [
      query(collection(db, 'users'), where('adminUids', 'array-contains', uid)),
      query(collection(db, 'users'), where('adminUid', '==', uid)),
    ];
    if (ecoleId) qs.push(query(collection(db, 'users'), where('ecoleIds', 'array-contains', ecoleId)));
    return qs;
  });
  const profs = rows
    .filter(isProf)
    .filter(p => !(ecoleId && Array.isArray(p.ecoleIds) && p.ecoleIds.length > 0 && !p.ecoleIds.includes(ecoleId)))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  return { profs, loading };
}
