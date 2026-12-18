'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';

/** Bandeau d'annonce du bonus de parrainage (visible seulement quand le bonus est actif ; masquable). */
export default function BonusBanner() {
  const { user } = useAuth();
  const [info, setInfo] = useState<{ endDate: string | null; maxAmount: number } | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/referral/bonus-summary?light=1', { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) return;
        const j = await res.json();
        if (cancelled || !j?.bonus?.enabled) return;
        const key = `bonus_banner_hidden_${j.bonus.endDate ?? 'open'}_${j.bonus.maxAmount}`;
        try { if (localStorage.getItem(key)) return; } catch { /* stockage indisponible */ }
        setInfo({ endDate: j.bonus.endDate, maxAmount: j.bonus.maxAmount });
      } catch { /* non bloquant */ }
    })();
    return () => { cancelled = true; };
  }, [user]);

  if (!info) return null;
  const end = info.endDate
    ? new Date(info.endDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    : null;
  const hide = () => {
    try { localStorage.setItem(`bonus_banner_hidden_${info.endDate ?? 'open'}_${info.maxAmount}`, '1'); } catch { /* ignoré */ }
    setInfo(null);
  };
  return (
    <div style={{ background: 'linear-gradient(90deg,#166534,#15803d)', color: 'white', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 14, flex: 1, minWidth: 220 }}>
        🎁 <strong>Parrainez et gagnez jusqu’à {info.maxAmount.toLocaleString('fr-FR')} FCFA par filleul</strong>
        {end ? ` — offre jusqu’au ${end}` : ' — offre limitée'}
      </span>
      <Link href="/referral" style={{ background: 'white', color: '#166534', padding: '6px 12px', borderRadius: 8, fontWeight: 700, fontSize: 13, textDecoration: 'none' }}>Voir le bonus</Link>
      <button onClick={hide} aria-label="Masquer" style={{ background: 'transparent', border: 'none', color: 'white', fontSize: 18, cursor: 'pointer' }}>✕</button>
    </div>
  );
}
